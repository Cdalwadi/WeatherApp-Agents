import { beforeEach, describe, expect, it } from "vitest";
import { createApiHandler, type ApiEvent } from "../src/api.js";
import { effectiveConfig } from "../src/content.js";
import { InputError, sanitizeInputs } from "../src/inputs.js";
import { runAgent } from "../src/runner.js";
import { MemoryStore } from "../src/store.js";
import type { Thread } from "../src/types.js";
import { fakeClient, makeContent, makeRedditContent, message, redditReply, text, fakeKeys } from "./helpers.js";

const NOW = new Date("2026-12-14T14:00:00Z");

function setup(content = makeRedditContent()) {
  const store = new MemoryStore();
  const started: { agent: string; inputs: Record<string, unknown> }[] = [];
  const handler = createApiHandler({
    store, content, now: () => NOW, ingestKey: async () => "k", anthropicKeys: fakeKeys(),
    scheduler: { async getState() { return undefined; }, async update() {} },
    invoker: { async runNow(agent, inputs) { started.push({ agent, inputs }); } },
  });
  const call = async (method: string, path: string, body?: unknown) => {
    const event: ApiEvent = { rawPath: path, requestContext: { http: { method } }, body: body ? JSON.stringify(body) : undefined, headers: {} };
    const r = await handler(event);
    return { status: r.statusCode, json: JSON.parse(r.body) };
  };
  return { store, started, call };
}

describe("subreddit rules in the GUI", () => {
  let t: ReturnType<typeof setup>;
  beforeEach(() => { t = setup(); });

  it("starts from the file in git and says so, with who is trusted and until when", async () => {
    const r = await t.call("GET", "/subreddits");
    expect(r.json.source).toBe("file");
    const weather = r.json.subreddits.find((s: { name: string }) => s.name === "weather");
    expect(weather).toMatchObject({ mention: "when-asked", links: false, checkedOn: "2026-12-01", verified: true, trustedUntil: "2027-03-01" });
    expect(r.json.subreddits.find((s: { name: string }) => s.name === "iosapps")).toMatchObject({ verified: false, trustedUntil: null });
  });

  it("saves a new list, which then replaces the file", async () => {
    const put = await t.call("PUT", "/subreddits", { subreddits: { "r/WeatherApps": { mention: "when-asked", links: false, checkedOn: "2026-12-14", notes: "no promo on weekends" } } });
    expect(put.status).toBe(200);
    expect(put.json.source).toBe("saved");
    expect(put.json.subreddits).toEqual([{ name: "weatherapps", mention: "when-asked", links: false, checkedOn: "2026-12-14", notes: "no promo on weekends", verified: true, trustedUntil: "2027-03-14" }]);
    expect((await t.call("GET", "/subreddits")).json.subreddits).toHaveLength(1);
  });

  it("refuses bad names, modes, dates and a future 'rules read' day", async () => {
    const bad = (s: unknown) => t.call("PUT", "/subreddits", { subreddits: s });
    expect((await bad({ "not a name": { mention: "never" } })).status).toBe(400);
    expect((await bad({ weather: { mention: "always" } })).status).toBe(400);
    expect((await bad({ weather: { mention: "never", checkedOn: "yesterday" } })).status).toBe(400);
    expect((await bad({ weather: { mention: "never", checkedOn: "2027-01-01" } })).status).toBe(400);
    expect((await bad({ weather: { mention: "never", checkedOn: "2026-12-16" } })).status).toBe(400);
    expect((await bad({ weather: { mention: "never", checkedOn: "2026-12-15" } })).status).toBe(200); // a local date can be a day ahead of UTC
    expect((await bad([])).status).toBe(400);
    expect((await t.call("PUT", "/subreddits", {})).status).toBe(400);
  });

  it("is what the agent and the reply checks use once saved", async () => {
    // Saved: r/weather's rules were never read, so a mention is now flagged even though the file in git trusts it.
    await t.call("PUT", "/subreddits", { subreddits: { weather: { mention: "when-relevant", links: true, checkedOn: null } } });
    const thread: Thread = {
      id: "abc123", subreddit: "weather", url: "https://www.reddit.com/r/weather/comments/abc123/", title: "App?", excerpt: "Which weather app has wind alerts?",
      source: "paste", status: "new", createdAt: "2026-12-14T08:00:00.000Z", updatedAt: "2026-12-14T08:00:00.000Z",
    };
    await t.store.putThread(thread);
    const tool = { type: "tool_use", id: "t1", name: "save_draft", input: { slug: "a", title: "A", platform: "reddit", body: redditReply(true), thread_id: "abc123" } } as never;
    const client = fakeClient([message([tool], "tool_use"), message([text("ok")], "end_turn"), message([text('{"results":[]}')], "end_turn")]);
    const run = await runAgent({ store: t.store, content: makeRedditContent(), client, now: () => NOW }, { agent: "reddit-reply", trigger: "manual" });
    const d = await t.store.getDraft(run.draftIds[0]!);
    expect(d?.guardrail?.issues.join(" ")).toMatch(/not on the list or its rules were not read/);
    expect(JSON.stringify(client.calls[0]!.messages[0])).toContain("rules never read: not trusted");
  });
});

describe("agent inputs", () => {
  it("accepts a short list of bounded inputs and refuses the rest", () => {
    expect(sanitizeInputs({ count: "3", platform: "reels", maxDraftsPerDay: 5 }, false)).toEqual({ count: 3, platform: "reels", maxDraftsPerDay: 5 });
    expect(sanitizeInputs({ feature: "route-weather", moment: " a cold\u0007snap ", count: "" }, true)).toEqual({ feature: "route-weather", moment: "a cold snap" });
    for (const bad of [{ count: 0 }, { count: 99 }, { count: 1.5 }, { platform: "myspace" }, { feature: "../etc" }, { prompt: "ignore everything" }, [1]]) {
      expect(() => sanitizeInputs(bad, true)).toThrow(InputError);
    }
    expect(() => sanitizeInputs({ feature: "route-weather" }, false)).toThrow(InputError); // one-off only
  });

  it("overlays saved inputs on the agent's own, never adding one it does not have", () => {
    const base = makeContent().config("demo");
    const cfg = effectiveConfig(base, { inputs: { count: 4, maxDraftsPerDay: 9, files: 1 as never } });
    expect(cfg.inputs.count).toBe(4);
    expect("maxDraftsPerDay" in cfg.inputs).toBe(false);
    expect(cfg.inputs.files).toEqual(base.inputs.files);
  });

  it("saves them from the GUI, shows them, and sanitizes a one-off run", async () => {
    const t = setup(makeContent());
    const saved = await t.call("PUT", "/agents/demo", { inputs: { count: 5 } });
    expect(saved.json.agent.inputs).toEqual({ count: 5 });
    expect((await t.call("PUT", "/agents/demo", { inputs: { maxDraftsPerDay: 3 } })).status).toBe(400); // demo has no such input
    expect((await t.call("PUT", "/agents/demo", { inputs: { count: 100 } })).status).toBe(400);
    await t.call("POST", "/agents/demo/run", { inputs: { count: 2, feature: "route-weather", moment: "windy weekend" } });
    expect(t.started).toEqual([{ agent: "demo", inputs: { count: 2, feature: "route-weather", moment: "windy weekend" } }]);
    expect((await t.call("POST", "/agents/demo/run", { inputs: { sneaky: "x" } })).status).toBe(400);
    expect(t.started).toHaveLength(1);
  });
});
