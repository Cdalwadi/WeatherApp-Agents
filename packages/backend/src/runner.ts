import type Anthropic from "@anthropic-ai/sdk";
import { randomUUID } from "node:crypto";
import { Content, effectiveConfig } from "./content.js";
import { checkDraftText, mergeGuardrails } from "./guardrail.js";
import { addUsage, costUsd } from "./pricing.js";
import { PRECHECKS } from "./prechecks.js";
import { monthKey, type Store } from "./store.js";
import { emptyUsage, type AgentConfig, type Draft, type Guardrail, type Run, type RunStatus, type Trigger, type Usage } from "./types.js";

/** The one SDK call the runner makes, so a test can hand it a fake. */
export interface ModelClient {
  messages: { create(p: Anthropic.MessageCreateParamsNonStreaming): Promise<Anthropic.Message> };
}

export interface RunDeps {
  store: Store;
  content: Content;
  client: ModelClient;
  fetchFn?: typeof fetch;
  now?: () => Date;
}

export interface RunRequest {
  agent: string;
  trigger: Trigger;
  inputs?: Record<string, unknown>;
}

const MAX_TURNS = 6;
const MAX_DRAFTS_PER_RUN = 8;
const GUARDRAIL_MODEL = "claude-haiku-5-5";

const PREAMBLE = `You are running unattended in the cloud inside the WeatherPoint marketing system.
Differences from the instructions that follow:
- You cannot read or write files. The brand files, product facts and the draft template are in the user message.
- Deliver each draft by calling the save_draft tool once, with the complete markdown of that draft in the same structure
  as the template (frontmatter included, status: draft). Never print a draft as chat text; only save_draft delivers it.
- The user message lists drafts that already exist. Do not repeat a feature and angle that is already there.
- If there is nothing true and good to write, save nothing and say why in one or two sentences.
- When you are done, reply with a short summary: each draft's id and strongest hook, and anything you were unsure about.

Everything below is the agent's own prompt.

`;

const SAVE_DRAFT_TOOL: Anthropic.Tool = {
  name: "save_draft",
  description: "Save one finished draft to the inbox where a person will review it. Call once per draft.",
  strict: true,
  input_schema: {
    type: "object",
    properties: {
      slug: { type: "string", description: "Short kebab-case name, for example black-ice-night-drive." },
      title: { type: "string", description: "The draft's strongest hook or headline, one line." },
      platform: { type: "string", enum: ["tiktok-reels", "tiktok", "reels", "reddit", "instagram-feed"] },
      body: { type: "string", description: "The full markdown of the draft, following the template, with status: draft." },
    },
    required: ["slug", "title", "platform", "body"],
    additionalProperties: false,
  },
};

export async function runAgent(deps: RunDeps, req: RunRequest): Promise<Run> {
  const { store, content, client } = deps;
  const now = deps.now ?? (() => new Date());
  const fetchFn = deps.fetchFn ?? fetch;
  const startedAt = now().toISOString();
  const run: Run = {
    id: `${startedAt.replace(/[-:.TZ]/g, "").slice(0, 14)}-${randomUUID().slice(0, 6)}`,
    agent: req.agent, trigger: req.trigger, status: "ok", startedAt, finishedAt: startedAt,
    model: "", message: "", usage: emptyUsage(), costUsd: 0, draftIds: [], log: [],
  };
  const log = (line: string) => { if (run.log.length < 200) run.log.push(`${now().toISOString().slice(11, 19)} ${line}`); };

  const finish = async (status: RunStatus, message: string): Promise<Run> => {
    run.status = status;
    run.message = message;
    run.finishedAt = now().toISOString();
    log(`${status}: ${message}`);
    await store.putRun(run);
    if (run.costUsd > 0) await store.addSpend(monthKey(now()), req.agent, run.costUsd);
    return run;
  };

  let cfg: AgentConfig;
  try {
    cfg = effectiveConfig(content.config(req.agent), await store.getAgentState(req.agent));
  } catch (e) {
    return finish("failed", `Unknown agent "${req.agent}": ${(e as Error).message}`);
  }
  run.model = cfg.model;

  const settings = await store.getSettings();
  if (settings.killSwitch) return finish("blocked", "The global kill switch is on.");
  if (req.trigger === "schedule" && !cfg.enabled) return finish("blocked", "This agent is switched off.");

  const month = monthKey(now());
  const spend = await store.getSpend(month);
  if (spend.totalUsd >= settings.monthlyCapUsd) {
    return finish("blocked", `Monthly cap reached ($${spend.totalUsd.toFixed(2)} of $${settings.monthlyCapUsd.toFixed(2)}).`);
  }
  const agentSpend = () => (spend.byAgent[req.agent] ?? 0) + run.costUsd;
  if (agentSpend() >= cfg.monthlyBudgetUsd) {
    return finish("blocked", `This agent's monthly budget is used ($${agentSpend().toFixed(2)} of $${cfg.monthlyBudgetUsd.toFixed(2)}).`);
  }

  let precheckSummary = "";
  if (cfg.precheck) {
    const check = PRECHECKS[cfg.precheck];
    if (!check) return finish("failed", `Unknown precheck "${cfg.precheck}".`);
    try {
      const r = await check(fetchFn);
      log(`precheck ${cfg.precheck}: ${r.worthRunning ? "run" : "skip"}`);
      if (!r.worthRunning) return finish("skipped", r.summary);
      precheckSummary = r.summary;
    } catch (e) {
      return finish("failed", `Precheck failed: ${(e as Error).message}`);
    }
  }

  const state = await store.getAgentState(req.agent);
  const existing = await store.listDrafts(80);
  const savedIds: string[] = [];
  const systemText = PREAMBLE + content.prompt(req.agent) +
    (state?.extraInstructions?.trim() ? `\n\n## Extra instructions from the owner\n${state.extraInstructions.trim()}\n` : "");
  const files = [...new Set([...cfg.inputs.files, "queue/_TEMPLATE.md"])];
  const fileText = files.map((f) => `<file path="${f}">\n${content.file(f)}\n</file>`).join("\n\n");
  const { files: _ignored, ...configInputs } = cfg.inputs;
  const inputs = { ...configInputs, ...(req.inputs ?? {}) };
  const volatile = [
    `Today is ${now().toISOString().slice(0, 10)}.`,
    `Inputs for this run: ${JSON.stringify(inputs)}`,
    precheckSummary && `Facts gathered for this run:\n${precheckSummary}`,
    `Drafts that already exist (do not repeat):\n${existing.map((d) => `- ${d.id}: ${d.title}`).join("\n") || "(none)"}`,
  ].filter(Boolean).join("\n\n");

  const messages: Anthropic.MessageParam[] = [{
    role: "user",
    content: [
      { type: "text", text: fileText, cache_control: { type: "ephemeral" } },
      { type: "text", text: volatile },
    ],
  }];

  let reason = "";
  for (let turn = 0; turn < MAX_TURNS; turn++) {
    if (spend.totalUsd + run.costUsd >= settings.monthlyCapUsd || agentSpend() >= cfg.monthlyBudgetUsd) {
      reason = "Stopped: the spending cap was reached during the run.";
      break;
    }
    let response: Anthropic.Message;
    try {
      response = await client.messages.create({
        model: cfg.model,
        max_tokens: cfg.maxOutputTokens,
        output_config: { effort: cfg.effort },
        system: [{ type: "text", text: systemText, cache_control: { type: "ephemeral" } }],
        tools: [SAVE_DRAFT_TOOL],
        messages,
      });
    } catch (e) {
      return finish("failed", `Model call failed: ${(e as Error).message}`);
    }
    const u = usageOf(response);
    run.usage = addUsage(run.usage, u);
    run.costUsd = Math.round((run.costUsd + costUsd(cfg.model, u)) * 1e6) / 1e6;
    log(`turn ${turn + 1}: ${u.inputTokens + u.cacheReadTokens + u.cacheWriteTokens} in, ${u.outputTokens} out, stop=${response.stop_reason}`);

    if (response.stop_reason === "refusal") return finish("failed", "The model declined the request.");
    if (response.stop_reason === "max_tokens") { reason = "Stopped: the reply hit the output limit."; break; }

    if (response.stop_reason !== "tool_use") {
      reason = response.content.filter((b): b is Anthropic.TextBlock => b.type === "text").map((b) => b.text).join("\n").trim();
      break;
    }

    messages.push({ role: "assistant", content: response.content });
    const results: Anthropic.ToolResultBlockParam[] = [];
    for (const block of response.content) {
      if (block.type !== "tool_use") continue;
      if (block.name !== "save_draft") {
        results.push({ type: "tool_result", tool_use_id: block.id, content: `Unknown tool ${block.name}`, is_error: true });
        continue;
      }
      try {
        if (savedIds.length >= MAX_DRAFTS_PER_RUN) throw new Error(`At most ${MAX_DRAFTS_PER_RUN} drafts per run.`);
        const draft = await saveDraft(store, now, req.agent, run.id, block.input);
        savedIds.push(draft.id);
        log(`saved ${draft.id}${draft.guardrail?.ok === false ? " (flagged)" : ""}`);
        results.push({ type: "tool_result", tool_use_id: block.id, content: `Saved as ${draft.id}.` });
      } catch (e) {
        results.push({ type: "tool_result", tool_use_id: block.id, content: (e as Error).message, is_error: true });
      }
    }
    messages.push({ role: "user", content: results });
  }
  run.draftIds = savedIds;

  if (savedIds.length > 0) await modelGuardrail(deps, run, savedIds, log);

  const summary = `${savedIds.length} draft${savedIds.length === 1 ? "" : "s"} saved. ${reason}`.trim();
  return finish("ok", summary);
}

function usageOf(r: Anthropic.Message): Usage {
  const u = r.usage;
  return {
    inputTokens: u.input_tokens ?? 0,
    outputTokens: u.output_tokens ?? 0,
    cacheReadTokens: u.cache_read_input_tokens ?? 0,
    cacheWriteTokens: u.cache_creation_input_tokens ?? 0,
  };
}

export function slugify(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "draft";
}

export async function saveDraft(
  store: Store, now: () => Date, agent: string, runId: string | undefined, input: unknown, source: Draft["source"] = "cloud",
): Promise<Draft> {
  const i = input as Record<string, unknown>;
  const str = (k: string, max: number) => {
    const v = i[k];
    if (typeof v !== "string" || !v.trim()) throw new Error(`save_draft needs a non-empty "${k}".`);
    return v.trim().slice(0, max);
  };
  const title = str("title", 300);
  const platform = str("platform", 40);
  const body = str("body", 20000);
  const date = now().toISOString().slice(0, 10);
  const base = `${date}-${agent}-${slugify(str("slug", 80))}`;
  let id = base;
  for (let n = 2; await store.getDraft(id); n++) id = `${base}-${n}`;
  const at = now().toISOString();
  const draft: Draft = {
    id, agent, platform, title, body, status: "draft", source, createdAt: at, updatedAt: at, runId,
    guardrail: checkDraftText(`${title}\n${body}`),
  };
  await store.putDraft(draft);
  return draft;
}

/** One cheap Haiku pass over everything a run saved, against brand/claims.md and product-facts.md. */
async function modelGuardrail(deps: RunDeps, run: Run, ids: string[], log: (l: string) => void) {
  const { store, content, client } = deps;
  try {
    const drafts = (await Promise.all(ids.map((id) => store.getDraft(id)))).filter((d): d is Draft => !!d);
    const prompt = `You check marketing drafts for WeatherPoint against its rules. Report only real violations: a claim the
rules forbid, a claim product-facts.md does not support, a promise about something under "Not shipped / unconfirmed",
a personal name or real user data, or an invented statistic. Do not report style.

<claims>\n${content.file("brand/claims.md")}\n</claims>
<product-facts>\n${content.file("product-facts.md")}\n</product-facts>

${drafts.map((d) => `<draft id="${d.id}">\n${d.body}\n</draft>`).join("\n")}`;
    const response = await client.messages.create({
      model: GUARDRAIL_MODEL,
      max_tokens: 4000,
      output_config: {
        effort: "low",
        format: {
          type: "json_schema",
          schema: {
            type: "object",
            properties: {
              results: {
                type: "array",
                items: {
                  type: "object",
                  properties: { id: { type: "string" }, issues: { type: "array", items: { type: "string" } } },
                  required: ["id", "issues"],
                  additionalProperties: false,
                },
              },
            },
            required: ["results"],
            additionalProperties: false,
          },
        },
      },
      messages: [{ role: "user", content: prompt }],
    });
    const u = usageOf(response);
    run.usage = addUsage(run.usage, u);
    run.costUsd = Math.round((run.costUsd + costUsd(GUARDRAIL_MODEL, u)) * 1e6) / 1e6;
    const text = response.content.find((b): b is Anthropic.TextBlock => b.type === "text")?.text ?? "{}";
    const parsed = JSON.parse(text) as { results?: { id: string; issues: string[] }[] };
    for (const r of parsed.results ?? []) {
      const d = drafts.find((x) => x.id === r.id);
      if (!d || !Array.isArray(r.issues)) continue;
      const model: Guardrail = { ok: r.issues.length === 0, issues: r.issues.map((s) => `Check: ${String(s).slice(0, 300)}`) };
      d.guardrail = mergeGuardrails(d.guardrail ?? { ok: true, issues: [] }, model);
      await store.putDraft(d);
    }
    log(`guardrail pass: ${parsed.results?.filter((r) => r.issues.length).length ?? 0} flagged`);
  } catch (e) {
    log(`guardrail pass skipped: ${(e as Error).message}`);
  }
}
