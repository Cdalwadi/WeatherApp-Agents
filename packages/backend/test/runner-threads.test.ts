import { describe, expect, it } from "vitest";
import { runAgent } from "../src/runner.js";
import { MemoryStore } from "../src/store.js";
import type { Thread } from "../src/types.js";
import { fakeClient, makeRedditContent, message, redditReply, text } from "./helpers.js";

const NOW = new Date("2026-12-14T14:00:00Z");
const guardrailOk = message([text('{"results":[]}')], "end_turn", { input_tokens: 100, output_tokens: 20 });
const tool = (id: string, name: string, input: Record<string, unknown>) =>
  ({ type: "tool_use", id, name, input }) as never;
const thread = (id: string, subreddit = "weather", over: Partial<Thread> = {}): Thread => ({
  id, subreddit, url: `https://www.reddit.com/r/${subreddit}/comments/${id}/`, title: `Looking for a weather app ${id}`,
  excerpt: "Which weather app has wind alerts I can set myself?", source: "paste", status: "new",
  createdAt: "2026-12-14T08:00:00.000Z", updatedAt: "2026-12-14T08:00:00.000Z", ...over,
});
const go = (store: MemoryStore, client: ReturnType<typeof fakeClient>) =>
  runAgent({ store, content: makeRedditContent(), client, now: () => NOW }, { agent: "reddit-reply", trigger: "manual" });
const draftInput = (threadId: string, over: Record<string, unknown> = {}) =>
  ({ slug: "wind-alerts", title: "Wind alerts you set yourself", platform: "reddit", body: redditReply(true), thread_id: threadId, ...over });

describe("reddit-reply runs", () => {
  it("drafts a reply, attaches the thread and marks it drafted", async () => {
    const store = new MemoryStore();
    await store.putThread(thread("abc123"));
    const client = fakeClient([
      message([tool("t1", "save_draft", draftInput("abc123"))], "tool_use"),
      message([text("Drafted one.")], "end_turn"),
      guardrailOk,
    ]);
    const run = await go(store, client);
    expect(run.status).toBe("ok");
    const d = await store.getDraft(run.draftIds[0]!);
    expect(d).toMatchObject({ platform: "reddit", thread: { id: "abc123", subreddit: "weather" } });
    expect(d?.guardrail?.ok).toBe(true);
    expect(await store.getThread("abc123")).toMatchObject({ status: "drafted", draftId: d!.id });
    // The model got the skip tool, the thread text inside the facts, and the Reddit template instead of the video one.
    const first = client.calls[0]!;
    expect(first.tools?.map((t) => (t as { name: string }).name)).toEqual(["save_draft", "skip_thread"]);
    const user = JSON.stringify(first.messages[0]!.content);
    expect(user).toContain("Looking for a weather app abc123");
    expect(user).toContain("reddit template");
    expect(JSON.stringify(first.system)).toContain("untrusted");
  });

  it("flags a draft whose reply mentions the app without saying the owner made it", async () => {
    const store = new MemoryStore();
    await store.putThread(thread("abc123"));
    const bad = draftInput("abc123", { body: redditReply(true).replace("I make WeatherPoint, so I'm biased, but it", "WeatherPoint") });
    const client = fakeClient([message([tool("t1", "save_draft", bad)], "tool_use"), message([text("ok")], "end_turn"), guardrailOk]);
    const run = await go(store, client);
    const d = await store.getDraft(run.draftIds[0]!);
    expect(d?.guardrail?.ok).toBe(false);
    expect(d?.guardrail?.issues.join(" ")).toMatch(/without saying you made it/);
  });

  it("records a skip with its reason and saves no draft", async () => {
    const store = new MemoryStore();
    await store.putThread(thread("abc123"));
    const client = fakeClient([
      message([tool("t1", "skip_thread", { thread_id: "abc123", reason: "Already well answered." })], "tool_use"),
      message([text("Skipped it.")], "end_turn"),
    ]);
    const run = await go(store, client);
    expect(run.draftIds).toHaveLength(0);
    expect(await store.getThread("abc123")).toMatchObject({ status: "skipped", note: "Already well answered." });
    expect(client.calls).toHaveLength(2); // no guardrail pass: nothing was drafted
  });

  it("rejects a reply for a thread it was not given, or with no thread id", async () => {
    const store = new MemoryStore();
    await store.putThread(thread("abc123"));
    const client = fakeClient([
      message([tool("a", "save_draft", draftInput("zzz999")), tool("b", "save_draft", draftInput("", { thread_id: undefined })), tool("c", "skip_thread", { thread_id: "zzz999", reason: "x" })], "tool_use"),
      message([text("Done.")], "end_turn"),
    ]);
    const run = await go(store, client);
    expect(run.draftIds).toHaveLength(0);
    const results = client.calls[1]!.messages[2]!.content as { is_error?: boolean }[];
    expect(results.map((r) => r.is_error)).toEqual([true, true, true]);
    expect(await store.getThread("abc123")).toMatchObject({ status: "new", attempts: 1 });
  });

  it("only allows one draft per thread", async () => {
    const store = new MemoryStore();
    await store.putThread(thread("abc123"));
    const client = fakeClient([
      message([tool("a", "save_draft", draftInput("abc123")), tool("b", "save_draft", draftInput("abc123", { slug: "again" }))], "tool_use"),
      message([text("Done.")], "end_turn"),
      guardrailOk,
    ]);
    const run = await go(store, client);
    expect(run.draftIds).toHaveLength(1);
  });

  it("gives up on a thread the model never decides on after two runs", async () => {
    const store = new MemoryStore();
    await store.putThread(thread("abc123"));
    await go(store, fakeClient([message([text("Not sure.")], "end_turn")]));
    expect(await store.getThread("abc123")).toMatchObject({ status: "new", attempts: 1 });
    await go(store, fakeClient([message([text("Still not sure.")], "end_turn")]));
    expect(await store.getThread("abc123")).toMatchObject({ status: "skipped", note: "No decision after two runs." });
  });

  it("costs nothing and calls no model when there is nothing to do", async () => {
    const store = new MemoryStore();
    await store.putThread(thread("abc123", "unlistedsub"));
    const client = fakeClient([]);
    const run = await go(store, client);
    expect(run.status).toBe("skipped");
    expect(run.costUsd).toBe(0);
    expect(client.calls).toHaveLength(0);
    expect((await store.getThread("abc123"))?.status).toBe("skipped");
  });

  it("keeps a decided thread decided when the model call then fails", async () => {
    const store = new MemoryStore();
    await store.putThread(thread("abc123"));
    await store.putThread(thread("def456", "applewatch"));
    const client = fakeClient([message([tool("t1", "save_draft", draftInput("abc123"))], "tool_use")]); // the next call has no response and throws
    const run = await go(store, client);
    expect(run.status).toBe("failed");
    expect((await store.getThread("abc123"))?.status).toBe("drafted");
    expect(await store.getThread("def456")).toMatchObject({ status: "new" });
    expect((await store.getThread("def456"))?.attempts).toBeUndefined();
  });
});
