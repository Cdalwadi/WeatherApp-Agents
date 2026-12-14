import { beforeEach, describe, expect, it } from "vitest";
import { createApiHandler, type ApiEvent } from "../src/api.js";
import { MemoryStore } from "../src/store.js";
import { makeRedditContent, redditReply, fakeKeys } from "./helpers.js";

const NOW = new Date("2026-12-14T14:00:00Z");
const url = "https://www.reddit.com/r/weather/comments/abc123/what_app_do_you_use/";
const good = { url, excerpt: "Which weather app has wind alerts? Thanks u/helper_guy for the earlier tip." };

function setup() {
  const store = new MemoryStore();
  const handler = createApiHandler({
    store, content: makeRedditContent(), now: () => NOW, ingestKey: async () => "secret-key", anthropicKeys: fakeKeys(),
    scheduler: { async getState() { return undefined; }, async update() {} },
    invoker: { async runNow() {} },
  });
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}, query: Record<string, string> = {}) => {
    const event: ApiEvent = { rawPath: path, requestContext: { http: { method } }, body: body ? JSON.stringify(body) : undefined, headers, queryStringParameters: query };
    const r = await handler(event);
    return { status: r.statusCode, json: JSON.parse(r.body) };
  };
  return { store, call };
}

describe("threads API", () => {
  let t: ReturnType<typeof setup>;
  beforeEach(() => { t = setup(); });

  it("adds a thread from a pasted link, scrubs usernames and does not add it twice", async () => {
    const r = await t.call("POST", "/threads", good);
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ duplicate: false, thread: { id: "abc123", subreddit: "weather", status: "new", source: "paste", title: "what app do you use" } });
    expect(r.json.thread.excerpt).not.toContain("helper_guy");
    const again = await t.call("POST", "/threads", good);
    expect(again.json.duplicate).toBe(true);
    expect((await t.call("GET", "/threads")).json.threads).toHaveLength(1);
  });

  it("refuses a bad link or too little text", async () => {
    expect((await t.call("POST", "/threads", { ...good, url: "https://example.com/r/weather/comments/abc123/" })).status).toBe(400);
    expect((await t.call("POST", "/threads", { url, excerpt: "hi" })).status).toBe(400);
    expect((await t.call("POST", "/threads", {})).status).toBe(400);
  });

  it("lets a person dismiss a thread and put it back, but not set the runner's states", async () => {
    await t.call("POST", "/threads", good);
    expect((await t.call("PUT", "/threads/abc123", { status: "dismissed" })).json.thread.status).toBe("dismissed");
    expect((await t.call("GET", "/threads", undefined, {}, { status: "new" })).json.threads).toHaveLength(0);
    expect((await t.call("PUT", "/threads/abc123", { status: "new" })).json.thread.status).toBe("new");
    expect((await t.call("PUT", "/threads/abc123", { status: "drafted" })).status).toBe(400);
    expect((await t.call("PUT", "/threads/nothere1", { status: "new" })).status).toBe(404);
    expect((await t.call("PUT", "/threads/../x", { status: "new" })).status).toBe(400); // a path trick is refused, not looked up
  });

  it("accepts a thread on the API-key route only with the right key", async () => {
    expect((await t.call("POST", "/ingest/threads", good)).status).toBe(401);
    expect((await t.call("POST", "/ingest/threads", good, { "x-api-key": "wrong-key!" })).status).toBe(401);
    const ok = await t.call("POST", "/ingest/threads", good, { "X-Api-Key": "secret-key" });
    expect(ok.status).toBe(200);
    expect(ok.json.thread.source).toBe("ingest");
  });

  it("re-checks a Reddit draft's reply when it is edited", async () => {
    await t.store.putDraft({
      id: "d1", agent: "reddit-reply", platform: "reddit", title: "t", body: redditReply(true), status: "draft", source: "cloud",
      createdAt: NOW.toISOString(), updatedAt: NOW.toISOString(), thread: { id: "abc123", url, subreddit: "weather", title: "x" },
    });
    const edited = await t.call("PUT", "/drafts/d1", { body: redditReply(true).replace("I make WeatherPoint, so I'm biased, but it", "WeatherPoint").concat("\nhttps://example.com") });
    expect(edited.json.draft.guardrail.ok).toBe(false);
    expect(edited.json.draft.guardrail.issues.join(" ")).toMatch(/without saying you made it/);
  });
});
