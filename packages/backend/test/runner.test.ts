import { describe, expect, it } from "vitest";
import { runAgent } from "../src/runner.js";
import { MemoryStore } from "../src/store.js";
import { fakeClient, goodDraft, makeContent, message, text, toolUse } from "./helpers.js";

const NOW = new Date("2026-12-14T14:00:00Z");
const deps = (store: MemoryStore, client: ReturnType<typeof fakeClient>, content = makeContent()) =>
  ({ store, content, client, now: () => NOW });

const guardrailOk = message([text('{"results":[]}')], "end_turn", { input_tokens: 100, output_tokens: 20 });

describe("runAgent", () => {
  it("saves drafts through the tool loop, records usage and spend", async () => {
    const store = new MemoryStore();
    const client = fakeClient([
      message([toolUse("t1", goodDraft)], "tool_use"),
      message([text("Saved one.")], "end_turn"),
      guardrailOk,
    ]);
    const run = await runAgent(deps(store, client), { agent: "demo", trigger: "manual" });
    expect(run.status).toBe("ok");
    expect(run.draftIds).toEqual(["2026-12-14-demo-sticky-air"]);
    expect((await store.getDraft(run.draftIds[0]!))?.status).toBe("draft");
    expect(run.usage.inputTokens).toBeGreaterThan(2000);
    expect(run.costUsd).toBeGreaterThan(0);
    expect((await store.getSpend("2026-12")).totalUsd).toBeCloseTo(run.costUsd, 6);
    // The cached block comes first in the user message and the system prompt is cached too.
    const first = client.calls[0]!;
    expect(JSON.stringify(first.system)).toContain("cache_control");
    expect(first.model).toBe("claude-sonnet-5-5");
    expect(first.tool_choice).toBeUndefined();
  });

  it("returns every tool result in one user message and replays the assistant turn unchanged", async () => {
    const store = new MemoryStore();
    const second = { ...goodDraft, slug: "raw-chill", title: "Raw chill" };
    const client = fakeClient([
      message([toolUse("a", goodDraft), toolUse("b", second)], "tool_use"),
      message([text("Done.")], "end_turn"),
      guardrailOk,
    ]);
    const run = await runAgent(deps(store, client), { agent: "demo", trigger: "manual" });
    expect(run.draftIds).toHaveLength(2);
    const followUp = client.calls[1]!.messages;
    expect(followUp).toHaveLength(3);
    expect((followUp[2]!.content as unknown[]).length).toBe(2);
  });

  it("blocks when the kill switch is on, without calling the model", async () => {
    const store = new MemoryStore();
    store.settings.killSwitch = true;
    const client = fakeClient([]);
    const run = await runAgent(deps(store, client), { agent: "demo", trigger: "schedule" });
    expect(run.status).toBe("blocked");
    expect(client.calls).toHaveLength(0);
  });

  it("blocks a scheduled run of a switched-off agent but allows a manual one", async () => {
    const store = new MemoryStore();
    await store.putAgentState("demo", { enabled: false });
    const off = await runAgent(deps(store, fakeClient([])), { agent: "demo", trigger: "schedule" });
    expect(off.status).toBe("blocked");
    const client = fakeClient([message([text("Nothing worth saving.")], "end_turn")]);
    const manual = await runAgent(deps(store, client), { agent: "demo", trigger: "manual" });
    expect(manual.status).toBe("ok");
    expect(manual.draftIds).toHaveLength(0);
  });

  it("blocks at the monthly cap and at the agent's own budget", async () => {
    const store = new MemoryStore();
    await store.addSpend("2026-12", "other", 10);
    expect((await runAgent(deps(store, fakeClient([])), { agent: "demo", trigger: "manual" })).status).toBe("blocked");

    const store2 = new MemoryStore();
    await store2.addSpend("2026-12", "demo", 3);
    const run = await runAgent(deps(store2, fakeClient([])), { agent: "demo", trigger: "manual" });
    expect(run.status).toBe("blocked");
    expect(run.message).toMatch(/budget/);
  });

  it("stops mid-run when the cap is crossed", async () => {
    const store = new MemoryStore();
    await store.putSettings({ killSwitch: false, monthlyCapUsd: 0.001 });
    const client = fakeClient([message([toolUse("t1", goodDraft)], "tool_use", { input_tokens: 100000 })]);
    const run = await runAgent(deps(store, client), { agent: "demo", trigger: "manual" });
    expect(client.calls).toHaveLength(2); // the agent call, then the guardrail pass (which fails on the empty fake and is skipped)
    expect(run.message).toMatch(/cap was reached/);
  });

  it("skips with no model call when the precheck finds nothing", async () => {
    const store = new MemoryStore();
    const client = fakeClient([]);
    const content = makeContent({ precheck: "nws-notable" });
    const quiet = async () => new Response(JSON.stringify({ features: [] }), { status: 200 });
    const run = await runAgent({ ...deps(store, client, content), fetchFn: quiet as typeof fetch }, { agent: "demo", trigger: "schedule" });
    expect(run.status).toBe("skipped");
    expect(run.costUsd).toBe(0);
    expect(client.calls).toHaveLength(0);
  });

  it("fails cleanly on a refusal and on a model error", async () => {
    const store = new MemoryStore();
    const refused = await runAgent(deps(store, fakeClient([message([], "refusal")])), { agent: "demo", trigger: "manual" });
    expect(refused.status).toBe("failed");
    const erroring = { messages: { create: async () => { throw new Error("overloaded"); } } };
    const failed = await runAgent({ store, content: makeContent(), client: erroring, now: () => NOW }, { agent: "demo", trigger: "manual" });
    expect(failed.status).toBe("failed");
    expect(failed.message).toMatch(/overloaded/);
  });

  it("flags a draft that breaks the claims, from the pattern scan and the model pass", async () => {
    const store = new MemoryStore();
    const bad = { ...goodDraft, slug: "bad", body: "Get instant real-time alerts powered by AI." };
    const client = fakeClient([
      message([toolUse("t1", bad)], "tool_use"),
      message([text("Done.")], "end_turn"),
      message([text(JSON.stringify({ results: [{ id: "2026-12-14-demo-bad", issues: ["Unsupported claim"] }] }))], "end_turn"),
    ]);
    const run = await runAgent(deps(store, client), { agent: "demo", trigger: "manual" });
    const d = await store.getDraft(run.draftIds[0]!);
    expect(d?.guardrail?.ok).toBe(false);
    expect(d?.guardrail?.issues.length).toBeGreaterThanOrEqual(3);
    expect(d?.guardrail?.issues.some((i) => i.startsWith("Check:"))).toBe(true);
  });

  it("gives a duplicate slug its own id and rejects an invalid tool call without crashing", async () => {
    const store = new MemoryStore();
    const client = fakeClient([
      message([toolUse("a", goodDraft), toolUse("b", goodDraft), toolUse("c", { slug: "x" })], "tool_use"),
      message([text("Done.")], "end_turn"),
      guardrailOk,
    ]);
    const run = await runAgent(deps(store, client), { agent: "demo", trigger: "manual" });
    expect(run.draftIds).toEqual(["2026-12-14-demo-sticky-air", "2026-12-14-demo-sticky-air-2"]);
    const results = client.calls[1]!.messages[2]!.content as { is_error?: boolean }[];
    expect(results[2]!.is_error).toBe(true);
  });
});
