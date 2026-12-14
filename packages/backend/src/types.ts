export type DraftStatus = "draft" | "approved" | "rejected" | "posted";
export type RunStatus = "ok" | "skipped" | "blocked" | "failed";
export type Trigger = "schedule" | "manual" | "local";

export interface AgentConfig {
  name: string;
  description: string;
  enabled: boolean;
  /** EventBridge Scheduler expression, e.g. cron(0 14 ? * MON,THU *) */
  schedule: string;
  scheduleTimezone: string;
  model: string;
  effort: "low" | "medium" | "high";
  maxOutputTokens: number;
  monthlyBudgetUsd: number;
  inputs: { files: string[]; [key: string]: unknown };
  /** Name of a code check that can skip the run (and its model cost) when there is nothing to write about. */
  precheck?: string;
  notes?: string;
}

/** What the GUI may change. Everything else comes from git. */
export interface AgentState {
  enabled?: boolean;
  schedule?: string;
  model?: string;
  monthlyBudgetUsd?: number;
  extraInstructions?: string;
  /** Overrides for the few inputs the GUI may change (see inputs.ts). */
  inputs?: Record<string, number | string>;
  updatedAt?: string;
}

/** What the reddit-reply agent may do in one subreddit. Kept in the store (edited in the GUI); the file in git seeds it. */
export interface SubredditRule {
  /** never: no mention of the app. when-asked: only if the thread asks for a recommendation. when-relevant: if it truly fits. */
  mention: "never" | "when-asked" | "when-relevant";
  links: boolean;
  /** The day the owner last read the subreddit's rules (YYYY-MM-DD). Null means never: the rule is not trusted. */
  checkedOn: string | null;
  notes?: string;
}

export interface Guardrail {
  ok: boolean;
  issues: string[];
}

export interface Draft {
  id: string;
  agent: string;
  platform: string;
  title: string;
  /** The full markdown of the draft (same shape as queue/_TEMPLATE.md). */
  body: string;
  status: DraftStatus;
  source: "cloud" | "local";
  createdAt: string;
  updatedAt: string;
  runId?: string;
  guardrail?: Guardrail;
  postedUrl?: string;
  postedAt?: string;
  /** For a Reddit reply: the thread it answers (set by the system, never by the model). */
  thread?: { id: string; url: string; subreddit: string; title: string };
}

export type ThreadStatus = "new" | "drafted" | "skipped" | "dismissed";

/**
 * A Reddit thread a person handed to the system (pasted in the GUI or sent to /ingest/threads). The text is what the
 * person pasted, never fetched, and is kept 30 days. Usernames are scrubbed on the way in; none is stored.
 */
export interface Thread {
  id: string;
  /** Canonical https://www.reddit.com/r/<sub>/comments/<id>/ address. */
  url: string;
  subreddit: string;
  title: string;
  excerpt: string;
  source: "paste" | "ingest";
  status: ThreadStatus;
  createdAt: string;
  updatedAt: string;
  /** Why it was skipped, or which draft answers it. */
  note?: string;
  draftId?: string;
  /** How many runs looked at it without deciding; two and it is skipped. */
  attempts?: number;
}

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

export interface Run {
  id: string;
  agent: string;
  trigger: Trigger;
  status: RunStatus;
  startedAt: string;
  finishedAt: string;
  model: string;
  message: string;
  usage: Usage;
  costUsd: number;
  draftIds: string[];
  log: string[];
}

export interface Settings {
  /** When true nothing calls a model, whatever the agents say. */
  killSwitch: boolean;
  monthlyCapUsd: number;
}

export const DEFAULT_SETTINGS: Settings = { killSwitch: false, monthlyCapUsd: 10 };

export const ALLOWED_MODELS = ["claude-haiku-5-5", "claude-sonnet-5-5", "claude-opus-5-5"] as const;

export function emptyUsage(): Usage {
  return { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
}
