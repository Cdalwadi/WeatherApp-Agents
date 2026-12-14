import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { DEFAULT_SETTINGS, type AgentState, type Draft, type Run, type Settings, type SubredditRule, type Thread } from "./types.js";

export interface Store {
  getSettings(): Promise<Settings>;
  putSettings(s: Settings): Promise<void>;
  getAgentState(name: string): Promise<AgentState | undefined>;
  putAgentState(name: string, s: AgentState): Promise<void>;
  putDraft(d: Draft): Promise<void>;
  getDraft(id: string): Promise<Draft | undefined>;
  /** Newest first. */
  listDrafts(limit?: number): Promise<Draft[]>;
  putRun(r: Run): Promise<void>;
  getRun(id: string): Promise<Run | undefined>;
  /** Newest first. */
  listRuns(limit?: number): Promise<Run[]>;
  /** undefined until the owner first saves the list in the GUI; then the file in git is only a seed. */
  getSubreddits(): Promise<Record<string, SubredditRule> | undefined>;
  putSubreddits(r: Record<string, SubredditRule>): Promise<void>;
  putThread(t: Thread): Promise<void>;
  getThread(id: string): Promise<Thread | undefined>;
  /** Newest first. */
  listThreads(limit?: number): Promise<Thread[]>;
  /** Money is counted in micro-dollars so the counters can be atomic integers. */
  addSpend(month: string, agent: string, usd: number): Promise<void>;
  getSpend(month: string): Promise<{ totalUsd: number; byAgent: Record<string, number> }>;
}

export function monthKey(d: Date): string {
  return d.toISOString().slice(0, 7);
}

const toMicro = (usd: number) => Math.round(usd * 1_000_000);
const fromMicro = (n: number) => n / 1_000_000;

export class MemoryStore implements Store {
  settings: Settings = { ...DEFAULT_SETTINGS };
  agents = new Map<string, AgentState>();
  drafts = new Map<string, Draft>();
  runs = new Map<string, Run>();
  threads = new Map<string, Thread>();
  subreddits: Record<string, SubredditRule> | undefined;
  spend = new Map<string, Map<string, number>>();

  async getSettings() { return { ...this.settings }; }
  async putSettings(s: Settings) { this.settings = { ...s }; }
  async getAgentState(name: string) { return this.agents.get(name); }
  async putAgentState(name: string, s: AgentState) { this.agents.set(name, { ...s }); }
  async putDraft(d: Draft) { this.drafts.set(d.id, { ...d }); }
  async getDraft(id: string) { return this.drafts.get(id); }
  async listDrafts(limit = 200) {
    return [...this.drafts.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit);
  }
  async putRun(r: Run) { this.runs.set(r.id, { ...r }); }
  async getRun(id: string) { return this.runs.get(id); }
  async listRuns(limit = 100) {
    return [...this.runs.values()].sort((a, b) => b.startedAt.localeCompare(a.startedAt)).slice(0, limit);
  }
  async getSubreddits() { return this.subreddits ? { ...this.subreddits } : undefined; }
  async putSubreddits(r: Record<string, SubredditRule>) { this.subreddits = { ...r }; }
  async putThread(t: Thread) { this.threads.set(t.id, { ...t }); }
  async getThread(id: string) { return this.threads.get(id); }
  async listThreads(limit = 100) {
    return [...this.threads.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit);
  }
  async addSpend(month: string, agent: string, usd: number) {
    const m = this.spend.get(month) ?? new Map<string, number>();
    m.set(agent, (m.get(agent) ?? 0) + toMicro(usd));
    this.spend.set(month, m);
  }
  async getSpend(month: string) {
    const m = this.spend.get(month) ?? new Map<string, number>();
    const byAgent: Record<string, number> = {};
    let total = 0;
    for (const [agent, micro] of m) { byAgent[agent] = fromMicro(micro); total += micro; }
    return { totalUsd: fromMicro(total), byAgent };
  }
}

/**
 * One table. Items:
 *   SETTINGS#global / SETTINGS          the kill switch and monthly cap
 *   AGENT#<name> / STATE                 the GUI's operational settings for an agent
 *   DRAFT#<id> / DRAFT   (gsi1 DRAFTS)   drafts, newest first through the index
 *   RUN#<id> / RUN       (gsi1 RUNS)     runs, kept 90 days (ttl)
 *   SETTINGS#reddit / SUBREDDITS         the reddit-reply agent's per-subreddit rules, edited in the GUI
 *   THREAD#<id> / THREAD (gsi1 THREADS)  Reddit threads handed in by hand, kept 30 days (ttl)
 *   SPEND#<yyyy-mm> / AGENT#<name>       atomic micro-dollar counters
 */
export class DynamoStore implements Store {
  private doc: DynamoDBDocumentClient;
  constructor(private table: string, client: DynamoDBClient = new DynamoDBClient({})) {
    this.doc = DynamoDBDocumentClient.from(client, { marshallOptions: { removeUndefinedValues: true } });
  }

  private async get<T>(pk: string, sk: string): Promise<T | undefined> {
    const r = await this.doc.send(new GetCommand({ TableName: this.table, Key: { pk, sk } }));
    return r.Item?.data as T | undefined;
  }

  private async put(pk: string, sk: string, data: unknown, extra: Record<string, unknown> = {}) {
    await this.doc.send(new PutCommand({ TableName: this.table, Item: { pk, sk, data, ...extra } }));
  }

  private async newest<T>(index: string, limit: number): Promise<T[]> {
    const r = await this.doc.send(new QueryCommand({
      TableName: this.table, IndexName: "gsi1", KeyConditionExpression: "gsi1pk = :p",
      ExpressionAttributeValues: { ":p": index }, ScanIndexForward: false, Limit: limit,
    }));
    return (r.Items ?? []).map((i) => i.data as T);
  }

  async getSettings() { return { ...DEFAULT_SETTINGS, ...(await this.get<Settings>("SETTINGS#global", "SETTINGS")) }; }
  async putSettings(s: Settings) { await this.put("SETTINGS#global", "SETTINGS", s); }
  getAgentState(name: string) { return this.get<AgentState>(`AGENT#${name}`, "STATE"); }
  async putAgentState(name: string, s: AgentState) { await this.put(`AGENT#${name}`, "STATE", s); }
  async putDraft(d: Draft) {
    await this.put(`DRAFT#${d.id}`, "DRAFT", d, { gsi1pk: "DRAFTS", gsi1sk: `${d.createdAt}#${d.id}` });
  }
  getDraft(id: string) { return this.get<Draft>(`DRAFT#${id}`, "DRAFT"); }
  listDrafts(limit = 200) { return this.newest<Draft>("DRAFTS", limit); }
  async putRun(r: Run) {
    const ttl = Math.floor(Date.parse(r.startedAt) / 1000) + 90 * 86400;
    await this.put(`RUN#${r.id}`, "RUN", r, { gsi1pk: "RUNS", gsi1sk: `${r.startedAt}#${r.id}`, ttl });
  }
  getRun(id: string) { return this.get<Run>(`RUN#${id}`, "RUN"); }
  listRuns(limit = 100) { return this.newest<Run>("RUNS", limit); }

  getSubreddits() { return this.get<Record<string, SubredditRule>>("SETTINGS#reddit", "SUBREDDITS"); }
  async putSubreddits(r: Record<string, SubredditRule>) { await this.put("SETTINGS#reddit", "SUBREDDITS", r); }
  async putThread(t: Thread) {
    const ttl = Math.floor(Date.parse(t.createdAt) / 1000) + 30 * 86400;
    await this.put(`THREAD#${t.id}`, "THREAD", t, { gsi1pk: "THREADS", gsi1sk: `${t.createdAt}#${t.id}`, ttl });
  }
  getThread(id: string) { return this.get<Thread>(`THREAD#${id}`, "THREAD"); }
  listThreads(limit = 100) { return this.newest<Thread>("THREADS", limit); }

  async addSpend(month: string, agent: string, usd: number) {
    await this.doc.send(new UpdateCommand({
      TableName: this.table, Key: { pk: `SPEND#${month}`, sk: `AGENT#${agent}` },
      UpdateExpression: "ADD micro :m", ExpressionAttributeValues: { ":m": toMicro(usd) },
    }));
  }

  async getSpend(month: string) {
    const r = await this.doc.send(new QueryCommand({
      TableName: this.table, KeyConditionExpression: "pk = :p", ExpressionAttributeValues: { ":p": `SPEND#${month}` },
    }));
    const byAgent: Record<string, number> = {};
    let total = 0;
    for (const item of r.Items ?? []) {
      const micro = Number(item.micro ?? 0);
      byAgent[String(item.sk).replace("AGENT#", "")] = fromMicro(micro);
      total += micro;
    }
    return { totalUsd: fromMicro(total), byAgent };
  }
}
