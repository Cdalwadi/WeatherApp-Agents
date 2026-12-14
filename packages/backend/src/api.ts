import { timingSafeEqual } from "node:crypto";
import { Content, assertSafeName, effectiveConfig } from "./content.js";
import type { AgentConfig } from "./types.js";
import { checkDraftText } from "./guardrail.js";
import { saveDraft } from "./runner.js";
import { monthKey, type Store } from "./store.js";
import { ALLOWED_MODELS, DEFAULT_SETTINGS, type AgentState, type Draft, type DraftStatus } from "./types.js";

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
      precheck: cfg.precheck ?? null, notes: cfg.notes ?? "", scheduleState: (await deps.scheduler.getState(name)) ?? null,
      spendUsd: spend[name] ?? 0,
      lastRun: lastRun ? { id: lastRun.id, status: lastRun.status, startedAt: lastRun.startedAt, message: lastRun.message, costUsd: lastRun.costUsd } : null,
    };
  }

  async function route(method: string, path: string, query: Record<string, string | undefined>, body: any, headers: Record<string, string | undefined>): Promise<unknown> {
    const parts = path.split("/").filter(Boolean);
    const [a, b, c] = parts;

    if (method === "POST" && a === "ingest" && b === "drafts") {
      const expected = await deps.ingestKey();
      const given = headers["x-api-key"] ?? "";
      if (!expected || given.length !== expected.length || !timingSafeEqual(Buffer.from(given), Buffer.from(expected))) {
        throw new HttpError(401, "Unauthorized");
      }
      const agent = knownAgent(String(body?.agent ?? "")).name;
      return { draft: await saveDraft(deps.store, now, agent, undefined, body, "local") };
    }

    if (method === "GET" && a === "agents" && !b) {
      const spend = (await deps.store.getSpend(monthKey(now()))).byAgent;
      return { agents: await Promise.all(deps.content.agentNames().map((n) => agentView(n, spend))) };
    }
    if (a === "agents" && b && !c && method === "PUT") return updateAgent(b, body);
    if (a === "agents" && b && c === "run" && method === "POST") {
      knownAgent(b);
      const inputs = body?.inputs && typeof body.inputs === "object" ? body.inputs : {};
      await deps.invoker.runNow(b, inputs);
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
    if (a === "settings" && method === "PUT") {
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

  async function updateDraft(id: string, body: any) {
    const draft = must(await deps.store.getDraft(id), "Draft not found");
    const next: Draft = { ...draft, updatedAt: now().toISOString() };
    if (body?.title !== undefined) next.title = String(body.title).trim().slice(0, 300) || draft.title;
    if (body?.body !== undefined) {
      next.body = String(body.body).slice(0, 20000);
      next.guardrail = checkDraftText(`${next.title}\n${next.body}`);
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

function must<T>(v: T | undefined, message: string): T {
  if (v === undefined) throw new HttpError(404, message);
  return v;
}

function number(v: unknown, min: number, max: number, name: string): number {
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw new HttpError(400, `${name} must be between ${min} and ${max}`);
  return n;
}
