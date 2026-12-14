import { timingSafeEqual } from "node:crypto";
import { Content, assertSafeName, effectiveConfig } from "./content.js";
import type { AgentConfig } from "./types.js";
import { InputError, sanitizeInputs } from "./inputs.js";
import { KeyError, type AnthropicKeys } from "./keys.js";
import { ThreadError, effectiveRule, effectiveRules, guardrailForDraft, loadRules, newThread, sanitizeRules } from "./reddit.js";
import { saveDraft } from "./runner.js";
import { monthKey, type Store } from "./store.js";
import { ALLOWED_MODELS, DEFAULT_SETTINGS, type AgentState, type Draft, type DraftStatus, type Thread } from "./types.js";

export interface Scheduler {
  /** undefined when the agent has no schedule in this deployment. */
  getState(agent: string): Promise<"ENABLED" | "DISABLED" | undefined>;
  update(agent: string, change: { state?: "ENABLED" | "DISABLED"; expression?: string }): Promise<void>;
}

export interface Invoker {
  runNow(agent: string, inputs: Record<string, unknown>): Promise<void>;
}

export interface ApiDeps {
  store: Store;
  content: Content;
  scheduler: Scheduler;
  invoker: Invoker;
  /** The key the local CLI sends to publish a draft. */
  ingestKey: () => Promise<string>;
  /** The Claude API key the runner uses: tested and replaced from the GUI, never read back out. */
  anthropicKeys: AnthropicKeys;
  now?: () => Date;
}

export interface ApiEvent {
  rawPath: string;
  body?: string;
  isBase64Encoded?: boolean;
  headers?: Record<string, string | undefined>;
  queryStringParameters?: Record<string, string | undefined>;
  requestContext: { http: { method: string } };
}
export interface ApiResult {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}

class HttpError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

const STATUSES: DraftStatus[] = ["draft", "approved", "rejected", "posted"];

export function createApiHandler(deps: ApiDeps) {
  const now = deps.now ?? (() => new Date());

  function knownAgent(name: string): AgentConfig {
    try {
      assertSafeName(name);
    } catch {
      throw new HttpError(400, "Bad agent name");
    }
    if (!deps.content.agentNames().includes(name)) throw new HttpError(404, "Unknown agent");
    return deps.content.config(name);
  }

  async function agentView(name: string, spend: Record<string, number>) {
    const base = deps.content.config(name);
    const state = await deps.store.getAgentState(name);
    const cfg = effectiveConfig(base, state);
    const lastRun = (await deps.store.listRuns(60)).find((r) => r.agent === name);
    return {
      name, description: cfg.description, enabled: cfg.enabled, schedule: cfg.schedule, scheduleTimezone: cfg.scheduleTimezone,
      model: cfg.model, monthlyBudgetUsd: cfg.monthlyBudgetUsd, extraInstructions: state?.extraInstructions ?? "",
      precheck: cfg.precheck ?? null, notes: cfg.notes ?? "", inputs: visibleInputs(cfg.inputs), scheduleState: (await deps.scheduler.getState(name)) ?? null,
      spendUsd: spend[name] ?? 0,
      lastRun: lastRun ? { id: lastRun.id, status: lastRun.status, startedAt: lastRun.startedAt, message: lastRun.message, costUsd: lastRun.costUsd } : null,
    };
  }

  async function route(method: string, path: string, query: Record<string, string | undefined>, body: any, headers: Record<string, string | undefined>): Promise<unknown> {
    const parts = path.split("/").filter(Boolean);
    const [a, b, c] = parts;

    if (method === "POST" && a === "ingest" && (b === "drafts" || b === "threads")) {
      const expected = await deps.ingestKey();
      const given = headers["x-api-key"] ?? "";
      if (!expected || given.length !== expected.length || !timingSafeEqual(Buffer.from(given), Buffer.from(expected))) {
        throw new HttpError(401, "Unauthorized");
      }
      if (b === "threads") return addThread(body, "ingest");
      const agent = knownAgent(String(body?.agent ?? "")).name;
      return { draft: await saveDraft(deps.store, now, agent, undefined, body, "local", { content: deps.content }) };
    }

    if (a === "subreddits" && !b && method === "GET") return subredditsView();
    if (a === "subreddits" && !b && method === "PUT") {
      let rules;
      try { rules = sanitizeRules(body?.subreddits, now()); } catch (e) {
        if (e instanceof ThreadError) throw new HttpError(400, e.message);
        throw e;
      }
      await deps.store.putSubreddits(rules);
      return subredditsView();
    }

    if (a === "threads" && !b && method === "POST") return addThread(body, "paste");
    if (a === "threads" && !b && method === "GET") {
      const threads = await deps.store.listThreads(100);
      return { threads: query.status ? threads.filter((t) => t.status === query.status) : threads };
    }
    if (a === "threads" && b && method === "PUT") return updateThread(b, body);

    if (method === "GET" && a === "agents" && !b) {
      const spend = (await deps.store.getSpend(monthKey(now()))).byAgent;
      return { agents: await Promise.all(deps.content.agentNames().map((n) => agentView(n, spend))) };
    }
    if (a === "agents" && b && !c && method === "PUT") return updateAgent(b, body);
    if (a === "agents" && b && c === "run" && method === "POST") {
      knownAgent(b);
      await deps.invoker.runNow(b, asInputs(body?.inputs, true));
      return { started: true };
    }

    if (a === "drafts" && !b && method === "GET") {
      const drafts = await deps.store.listDrafts(200);
      const status = query.status;
      return { drafts: status ? drafts.filter((d) => d.status === status) : drafts };
    }
    if (a === "drafts" && b && method === "GET") return { draft: must(await deps.store.getDraft(b), "Draft not found") };
    if (a === "drafts" && b && method === "PUT") return updateDraft(b, body);

    if (a === "runs" && !b && method === "GET") return { runs: (await deps.store.listRuns(100)).map(({ log: _l, ...r }) => r) };
    if (a === "runs" && b && method === "GET") return { run: must(await deps.store.getRun(b), "Run not found") };

    if (a === "spend" && method === "GET") {
      const month = monthKey(now());
      const [spend, settings] = await Promise.all([deps.store.getSpend(month), deps.store.getSettings()]);
      return { month, ...spend, capUsd: settings.monthlyCapUsd, killSwitch: settings.killSwitch };
    }
    if (a === "settings" && b === "anthropic-key") {
      if (!c && method === "GET") return deps.anthropicKeys.status();
      if (c === "test" && method === "POST") return deps.anthropicKeys.verifyStored();
      if (!c && method === "PUT") {
        try {
          await deps.anthropicKeys.verifyAndSave(body?.key);
        } catch (e) {
          if (e instanceof KeyError) throw new HttpError(e.status, e.message);
          throw e;
        }
        return { ...(await deps.anthropicKeys.status()), saved: true };
      }
    }
    if (a === "settings" && !b && method === "PUT") {
      const current = await deps.store.getSettings();
      const next = { ...DEFAULT_SETTINGS, ...current };
      if (body?.killSwitch !== undefined) next.killSwitch = body.killSwitch === true;
      if (body?.monthlyCapUsd !== undefined) next.monthlyCapUsd = number(body.monthlyCapUsd, 0, 200, "monthlyCapUsd");
      await deps.store.putSettings(next);
      return { settings: next };
    }
    throw new HttpError(404, "Not found");
  }

  async function updateAgent(name: string, body: any) {
    knownAgent(name);
    const state: AgentState = { ...((await deps.store.getAgentState(name)) ?? {}) };
    if (body?.enabled !== undefined) state.enabled = body.enabled === true;
    if (body?.model !== undefined) {
      if (!(ALLOWED_MODELS as readonly string[]).includes(body.model)) throw new HttpError(400, "Model not allowed");
      state.model = body.model;
    }
    if (body?.monthlyBudgetUsd !== undefined) state.monthlyBudgetUsd = number(body.monthlyBudgetUsd, 0, 100, "monthlyBudgetUsd");
    if (body?.extraInstructions !== undefined) state.extraInstructions = String(body.extraInstructions).slice(0, 4000);
    if (body?.inputs !== undefined) {
      const known = knownAgent(name).inputs;
      const given = asInputs(body.inputs, false);
      for (const k of Object.keys(given)) if (!(k in known)) throw new HttpError(400, `${name} has no "${k}" input`);
      state.inputs = { ...(state.inputs ?? {}), ...given };
    }
    if (body?.schedule !== undefined) {
      if (typeof body.schedule !== "string" || !/^(cron|rate)\([^()]{3,80}\)$/.test(body.schedule)) throw new HttpError(400, "Schedule must be cron(...) or rate(...)");
      state.schedule = body.schedule;
    }
    state.updatedAt = now().toISOString();
    // The schedule is changed first: if AWS refuses, nothing is saved and the GUI shows the error.
    if (body?.enabled !== undefined || body?.schedule !== undefined) {
      await deps.scheduler.update(name, {
        state: body?.enabled !== undefined ? (state.enabled ? "ENABLED" : "DISABLED") : undefined,
        expression: body?.schedule,
      });
    }
    await deps.store.putAgentState(name, state);
    const spend = (await deps.store.getSpend(monthKey(now()))).byAgent;
    return { agent: await agentView(name, spend) };
  }

  async function subredditsView() {
    const saved = await deps.store.getSubreddits();
    const rules = saved ?? loadRules(deps.content);
    const at = now();
    const subreddits = Object.entries(rules).sort(([x], [y]) => x.localeCompare(y)).map(([name, r]) => {
      const e = effectiveRule(rules, name, at);
      const trustedUntil = r.checkedOn ? new Date(Date.parse(r.checkedOn) + 90 * 86_400_000).toISOString().slice(0, 10) : null;
      return { name, mention: r.mention, links: r.links, checkedOn: r.checkedOn, notes: r.notes ?? "", verified: e.verified, trustedUntil };
    });
    return { subreddits, source: saved ? "saved" : "file" };
  }

  async function addThread(body: any, source: Thread["source"]) {
    let thread: Thread;
    try {
      thread = newThread(body ?? {}, source, now());
    } catch (e) {
      if (e instanceof ThreadError) throw new HttpError(400, e.message);
      throw e;
    }
    const existing = await deps.store.getThread(thread.id);
    if (existing) return { thread: existing, duplicate: true };
    await deps.store.putThread(thread);
    return { thread, duplicate: false };
  }

  async function updateThread(id: string, body: any) {
    if (!/^[a-z0-9]{3,10}$/.test(id)) throw new HttpError(400, "Bad thread id");
    const thread = must(await deps.store.getThread(id), "Thread not found");
    // A person can dismiss a thread or put it back in the queue; the runner owns the other two states.
    if (body?.status !== "dismissed" && body?.status !== "new") throw new HttpError(400, "Status must be dismissed or new");
    const next: Thread = { ...thread, status: body.status, updatedAt: now().toISOString() };
    if (body.status === "new") { next.attempts = 0; next.note = undefined; }
    await deps.store.putThread(next);
    return { thread: next };
  }

  async function updateDraft(id: string, body: any) {
    const draft = must(await deps.store.getDraft(id), "Draft not found");
    const next: Draft = { ...draft, updatedAt: now().toISOString() };
    if (body?.title !== undefined) next.title = String(body.title).trim().slice(0, 300) || draft.title;
    if (body?.body !== undefined) {
      next.body = String(body.body).slice(0, 20000);
      next.guardrail = guardrailForDraft(next, await effectiveRules(deps.store, deps.content), now());
    }
    if (body?.status !== undefined) {
      if (!STATUSES.includes(body.status)) throw new HttpError(400, "Bad status");
      next.status = body.status;
      if (next.status === "posted") next.postedAt = now().toISOString();
    }
    if (body?.postedUrl !== undefined) {
      const url = String(body.postedUrl).trim();
      if (url && !/^https:\/\/[^\s]+$/.test(url)) throw new HttpError(400, "Posted URL must start with https://");
      next.postedUrl = url || undefined;
    }
    await deps.store.putDraft(next);
    return { draft: next };
  }

  return async function handler(event: ApiEvent): Promise<ApiResult> {
    const json = (statusCode: number, data: unknown): ApiResult => ({
      statusCode, headers: { "content-type": "application/json", "cache-control": "no-store" }, body: JSON.stringify(data),
    });
    try {
      let body: unknown = undefined;
      if (event.body) {
        const raw = event.isBase64Encoded ? Buffer.from(event.body, "base64").toString("utf8") : event.body;
        if (raw.length > 100_000) throw new HttpError(413, "Body too large");
        try { body = JSON.parse(raw); } catch { throw new HttpError(400, "Body must be JSON"); }
      }
      const headers = Object.fromEntries(Object.entries(event.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
      return json(200, await route(event.requestContext.http.method, event.rawPath, event.queryStringParameters ?? {}, body, headers));
    } catch (e) {
      if (e instanceof HttpError) return json(e.status, { error: e.message });
      console.error("api error", (e as Error).message);
      return json(500, { error: "Internal error" });
    }
  };
}

function asInputs(raw: unknown, oneOff: boolean): Record<string, number | string> {
  try {
    return sanitizeInputs(raw, oneOff);
  } catch (e) {
    if (e instanceof InputError) throw new HttpError(400, e.message);
    throw e;
  }
}

/** The inputs a person can see and change: everything the agent's config carries except its file lists. */
function visibleInputs(inputs: Record<string, unknown>): Record<string, number | string> {
  const out: Record<string, number | string> = {};
  for (const [k, v] of Object.entries(inputs)) {
    if (k !== "files" && k !== "template" && (typeof v === "number" || typeof v === "string")) out[k] = v;
  }
  return out;
}

function must<T>(v: T | undefined, message: string): T {
  if (v === undefined) throw new HttpError(404, message);
  return v;
}

function number(v: unknown, min: number, max: number, name: string): number {
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw new HttpError(400, `${name} must be between ${min} and ${max}`);
  return n;
}
