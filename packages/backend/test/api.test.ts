import { beforeEach, describe, expect, it } from "vitest";
import { createApiHandler, type ApiEvent, type Invoker, type Scheduler } from "../src/api.js";
import { MemoryStore } from "../src/store.js";
import { makeContent, fakeKeys } from "./helpers.js";

const NOW = new Date("2026-12-14T14:00:00Z");

function setup() {
  const store = new MemoryStore();
  const schedules = new Map<string, { state: "ENABLED" | "DISABLED"; expression?: string }>([["demo", { state: "DISABLED" }]]);
  const scheduler: Scheduler = {
    async getState(a) { return schedules.get(a)?.state; },
    async update(a, c) { const s = schedules.get(a); if (s) schedules.set(a, { state: c.state ?? s.state, expression: c.expression ?? s.expression }); },
  };
  const started: unknown[] = [];
  const invoker: Invoker = { async runNow(agent, inputs) { started.push({ agent, inputs }); } };
  const handler = createApiHandler({ store, content: makeContent(), scheduler, invoker, ingestKey: async () => "secret-key", anthropicKeys: fakeKeys(), now: () => NOW });
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}, query: Record<string, string> = {}) => {
    const event: ApiEvent = { rawPath: path, requestContext: { http: { method } }, body: body ? JSON.stringify(body) : undefined, headers, queryStringParameters: query };
    const r = await handler(event);
    return { status: r.statusCode, json: JSON.parse(r.body) };
  };
  return { store, schedules, started, call };
}

const draftBody = { agent: "demo", slug: "a", title: "A title", platform: "reddit", body: "Hello" };

describe("API", () => {
  let t: ReturnType<typeof setup>;
  beforeEach(() => { t = setup(); });

  it("lists agents with the schedule's real state", async () => {
    const r = await t.call("GET", "/agents");
    expect(r.status).toBe(200);
    expect(r.json.agents[0]).toMatchObject({ name: "demo", scheduleState: "DISABLED", model: "claude-sonnet-5-5", spendUsd: 0 });
  });

  it("toggles an agent: the schedule and the saved state change together", async () => {
    const r = await t.call("PUT", "/agents/demo", { enabled: true, schedule: "cron(0 10 * * ? *)", extraInstructions: "Focus on wind." });
    expect(r.status).toBe(200);
    expect(t.schedules.get("demo")).toEqual({ state: "ENABLED", expression: "cron(0 10 * * ? *)" });
    expect(r.json.agent).toMatchObject({ enabled: true, schedule: "cron(0 10 * * ? *)", extraInstructions: "Focus on wind." });
  });

  it("rejects a model off the allowlist, a bad schedule and a silly budget", async () => {
    expect((await t.call("PUT", "/agents/demo", { model: "gpt-9" })).status).toBe(400);
    expect((await t.call("PUT", "/agents/demo", { schedule: "every day" })).status).toBe(400);
    expect((await t.call("PUT", "/agents/demo", { monthlyBudgetUsd: 5000 })).status).toBe(400);
    expect((await t.call("PUT", "/agents/Bad_Name", {})).status).toBe(400);
    expect((await t.call("PUT", "/agents/ghost", {})).status).toBe(404);
    expect(await t.store.getAgentState("demo")).toBeUndefined();
  });

  it("starts a manual run through the runner", async () => {
    const r = await t.call("POST", "/agents/demo/run", { inputs: { count: 2 } });
    expect(r.json).toEqual({ started: true });
    expect(t.started).toEqual([{ agent: "demo", inputs: { count: 2 } }]);
    expect((await t.call("POST", "/agents/nope/run")).status).toBe(404);
  });

  it("ingests a local draft only with the right key", async () => {
    expect((await t.call("POST", "/ingest/drafts", draftBody)).status).toBe(401);
    expect((await t.call("POST", "/ingest/drafts", draftBody, { "X-Api-Key": "wrong-key!" })).status).toBe(401);
    const ok = await t.call("POST", "/ingest/drafts", draftBody, { "X-Api-Key": "secret-key" });
    expect(ok.status).toBe(200);
    expect(ok.json.draft).toMatchObject({ id: "2026-12-14-demo-a", source: "local", status: "draft" });
  });

  it("edits a draft, re-checks the claims, and moves it through approve and posted", async () => {
    await t.call("POST", "/ingest/drafts", draftBody, { "x-api-key": "secret-key" });
    const id = "2026-12-14-demo-a";
    const edited = await t.call("PUT", `/drafts/${id}`, { body: "Instant real-time alerts" });
    expect(edited.json.draft.guardrail.ok).toBe(false);
    expect((await t.call("PUT", `/drafts/${id}`, { status: "approved" })).json.draft.status).toBe("approved");
    expect((await t.call("PUT", `/drafts/${id}`, { status: "posted", postedUrl: "javascript:alert(1)" })).status).toBe(400);
    const posted = await t.call("PUT", `/drafts/${id}`, { status: "posted", postedUrl: "https://www.tiktok.com/@x/video/1" });
    expect(posted.json.draft).toMatchObject({ status: "posted", postedAt: NOW.toISOString() });
    expect((await t.call("GET", "/drafts", undefined, {}, { status: "posted" })).json.drafts).toHaveLength(1);
    expect((await t.call("GET", "/drafts", undefined, {}, { status: "draft" })).json.drafts).toHaveLength(0);
    expect((await t.call("GET", "/drafts/missing")).status).toBe(404);
  });

  it("reports spend and changes the kill switch and cap", async () => {
    await t.store.addSpend("2026-12", "demo", 1.25);
    const s = await t.call("GET", "/spend");
    expect(s.json).toMatchObject({ month: "2026-12", totalUsd: 1.25, capUsd: 10, killSwitch: false, byAgent: { demo: 1.25 } });
    await t.call("PUT", "/settings", { killSwitch: true, monthlyCapUsd: 5 });
    expect((await t.call("GET", "/spend")).json).toMatchObject({ capUsd: 5, killSwitch: true });
    expect((await t.call("PUT", "/settings", { monthlyCapUsd: -1 })).status).toBe(400);
  });

  it("answers 404 for unknown routes and never leaks an internal error", async () => {
    expect((await t.call("GET", "/nothing")).status).toBe(404);
    const broken = createApiHandler({ store: { listDrafts: async () => { throw new Error("secret detail"); } } as never, content: makeContent(), scheduler: {} as never, invoker: {} as never, ingestKey: async () => "k", anthropicKeys: fakeKeys() });
    const r = await broken({ rawPath: "/drafts", requestContext: { http: { method: "GET" } } });
    expect(r.statusCode).toBe(500);
    expect(r.body).not.toContain("secret detail");
  });
});
