import { currentToken, loadConfig, startLogin } from "./auth";

export interface Guardrail { ok: boolean; issues: string[] }
export interface Draft {
  id: string; agent: string; platform: string; title: string; body: string;
  status: "draft" | "approved" | "rejected" | "posted"; source: "cloud" | "local";
  createdAt: string; updatedAt: string; runId?: string; guardrail?: Guardrail; postedUrl?: string; postedAt?: string;
  thread?: { id: string; url: string; subreddit: string; title: string };
}
export interface Thread {
  id: string; url: string; subreddit: string; title: string; excerpt: string; source: "paste" | "ingest";
  status: "new" | "drafted" | "skipped" | "dismissed"; createdAt: string; updatedAt: string; note?: string; draftId?: string;
}
export interface Agent {
  name: string; description: string; enabled: boolean; schedule: string; scheduleTimezone: string; model: string;
  monthlyBudgetUsd: number; extraInstructions: string; precheck: string | null; notes: string;
  scheduleState: "ENABLED" | "DISABLED" | null; spendUsd: number; inputs: Record<string, number | string>;
  lastRun: { id: string; status: string; startedAt: string; message: string; costUsd: number } | null;
}
export interface Subreddit {
  name: string; mention: "never" | "when-asked" | "when-relevant"; links: boolean; checkedOn: string | null; notes: string;
  verified: boolean; trustedUntil: string | null;
}
export interface KeyStatus { configured: boolean; lastModified: string | null }
export interface Run {
  id: string; agent: string; trigger: string; status: "ok" | "skipped" | "blocked" | "failed"; startedAt: string; finishedAt: string;
  model: string; message: string; costUsd: number; draftIds: string[]; log?: string[];
  usage: { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number };
}
export interface Spend { month: string; totalUsd: number; byAgent: Record<string, number>; capUsd: number; killSwitch: boolean }

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = currentToken();
  if (!token) {
    await startLogin();
    throw new Error("Signing in…");
  }
  const c = await loadConfig();
  const res = await fetch(c.apiUrl + path, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401) {
    await startLogin();
    throw new Error("Signing in…");
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((json as { error?: string }).error ?? `Request failed (${res.status})`);
  return json as T;
}

export const api = {
  agents: () => call<{ agents: Agent[] }>("GET", "/agents").then((r) => r.agents),
  updateAgent: (name: string, patch: Partial<Pick<Agent, "enabled" | "schedule" | "model" | "monthlyBudgetUsd" | "extraInstructions" | "inputs">>) =>
    call<{ agent: Agent }>("PUT", `/agents/${name}`, patch).then((r) => r.agent),
  runNow: (name: string, inputs: Record<string, number | string> = {}) => call<{ started: boolean }>("POST", `/agents/${name}/run`, { inputs }),
  subreddits: () => call<{ subreddits: Subreddit[]; source: "saved" | "file" }>("GET", "/subreddits"),
  saveSubreddits: (rows: Subreddit[]) =>
    call<{ subreddits: Subreddit[]; source: "saved" | "file" }>("PUT", "/subreddits", {
      subreddits: Object.fromEntries(rows.map((r) => [r.name, { mention: r.mention, links: r.links, checkedOn: r.checkedOn, notes: r.notes }])),
    }),
  drafts: () => call<{ drafts: Draft[] }>("GET", "/drafts").then((r) => r.drafts),
  updateDraft: (id: string, patch: Partial<Pick<Draft, "title" | "body" | "status" | "postedUrl">>) =>
    call<{ draft: Draft }>("PUT", `/drafts/${id}`, patch).then((r) => r.draft),
  threads: () => call<{ threads: Thread[] }>("GET", "/threads").then((r) => r.threads),
  addThread: (t: { url: string; title?: string; excerpt: string }) => call<{ thread: Thread; duplicate: boolean }>("POST", "/threads", t),
  setThreadStatus: (id: string, status: "dismissed" | "new") => call<{ thread: Thread }>("PUT", `/threads/${id}`, { status }).then((r) => r.thread),
  runs: () => call<{ runs: Run[] }>("GET", "/runs").then((r) => r.runs),
  run: (id: string) => call<{ run: Run }>("GET", `/runs/${id}`).then((r) => r.run),
  spend: () => call<Spend>("GET", "/spend"),
  keyStatus: () => call<KeyStatus>("GET", "/settings/anthropic-key"),
  testKey: () => call<{ ok: boolean; message: string }>("POST", "/settings/anthropic-key/test", {}),
  saveKey: (key: string) => call<KeyStatus & { saved: boolean }>("PUT", "/settings/anthropic-key", { key }),
  updateSettings: (patch: { killSwitch?: boolean; monthlyCapUsd?: number }) => call("PUT", "/settings", patch),
};
