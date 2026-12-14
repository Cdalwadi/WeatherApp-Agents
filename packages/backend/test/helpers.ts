import type Anthropic from "@anthropic-ai/sdk";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Content } from "../src/content.js";
import type { ModelClient } from "../src/runner.js";

export function makeContent(extraConfig: Record<string, unknown> = {}): Content {
  const root = mkdtempSync(join(tmpdir(), "wpm-"));
  mkdirSync(join(root, "agents", "demo"), { recursive: true });
  mkdirSync(join(root, "brand"), { recursive: true });
  mkdirSync(join(root, "queue"), { recursive: true });
  writeFileSync(join(root, "agents", "demo", "agent.md"), "# Agent: demo\nWrite a script.");
  writeFileSync(join(root, "agents", "demo", "config.json"), JSON.stringify({
    description: "demo", enabled: true, schedule: "cron(0 9 * * ? *)", model: "claude-sonnet-5-5", monthlyBudgetUsd: 3,
    inputs: { count: 1, files: ["product-facts.md", "brand/claims.md"] }, ...extraConfig,
  }));
  writeFileSync(join(root, "product-facts.md"), "facts");
  writeFileSync(join(root, "brand", "claims.md"), "claims");
  writeFileSync(join(root, "queue", "_TEMPLATE.md"), "template");
  return new Content(root);
}

export function message(content: Anthropic.ContentBlock[], stop: string, usage: Partial<Anthropic.Usage> = {}): Anthropic.Message {
  return {
    id: "msg_1", type: "message", role: "assistant", model: "m", content, stop_reason: stop, stop_sequence: null,
    usage: { input_tokens: 1000, output_tokens: 500, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, ...usage },
  } as unknown as Anthropic.Message;
}

export const toolUse = (id: string, input: Record<string, unknown>): Anthropic.ContentBlock =>
  ({ type: "tool_use", id, name: "save_draft", input }) as Anthropic.ContentBlock;

export const text = (t: string): Anthropic.ContentBlock => ({ type: "text", text: t }) as Anthropic.ContentBlock;

/** A fake that plays back canned responses in order and records the requests it was sent. */
export function fakeClient(responses: Anthropic.Message[]): ModelClient & { calls: Anthropic.MessageCreateParamsNonStreaming[] } {
  const calls: Anthropic.MessageCreateParamsNonStreaming[] = [];
  return {
    calls,
    messages: {
      async create(p) {
        calls.push(p);
        const next = responses.shift();
        if (!next) throw new Error("fake client ran out of responses");
        return next;
      },
    },
  };
}

export const goodDraft = {
  slug: "sticky-air", title: "Sticky air is a setting, not a mood", platform: "tiktok-reels",
  body: "---\nstatus: draft\n---\nA calm script about sticky air.",
};

/** A content root with the reddit-reply agent and a rules file: r/weather read recently (may mention when asked), r/iosapps never read. */
export function makeRedditContent(): Content {
  const root = mkdtempSync(join(tmpdir(), "wpm-reddit-"));
  mkdirSync(join(root, "agents", "reddit-reply"), { recursive: true });
  mkdirSync(join(root, "brand"), { recursive: true });
  mkdirSync(join(root, "queue"), { recursive: true });
  writeFileSync(join(root, "agents", "reddit-reply", "agent.md"), "# Agent: reddit-reply\nDraft replies.");
  writeFileSync(join(root, "agents", "reddit-reply", "config.json"), JSON.stringify({
    description: "reddit", enabled: true, schedule: "cron(0 10 * * ? *)", model: "claude-sonnet-5-5", monthlyBudgetUsd: 2,
    precheck: "pending-threads",
    inputs: { template: "queue/_TEMPLATE-reddit.md", maxThreadsPerRun: 5, maxDraftsPerDay: 3, files: ["product-facts.md", "brand/reddit-subreddits.json"] },
  }));
  writeFileSync(join(root, "product-facts.md"), "facts");
  writeFileSync(join(root, "brand", "claims.md"), "claims");
  writeFileSync(join(root, "brand", "reddit-subreddits.json"), JSON.stringify({
    subreddits: {
      weather: { mention: "when-asked", links: false, checkedOn: "2026-12-01" },
      iosapps: { mention: "when-relevant", links: true, checkedOn: null },
      applewatch: { mention: "when-relevant", links: true, checkedOn: "2026-12-10", notes: "weekly thread only" },
    },
  }));
  writeFileSync(join(root, "queue", "_TEMPLATE-reddit.md"), "reddit template");
  return new Content(root);
}

export const redditReply = (mention = true) =>
  `---\nagent: reddit-reply\nplatform: reddit\nsubreddit: weather\nstatus: draft\n---\n\n## Why this thread\nThey asked for an app.\n\n## Reply\n${
    mention ? "Wind alerts you set yourself help on days like that. I make WeatherPoint, so I'm biased, but it lets you pick the gust speed." : "Check the gust forecast and set a threshold you care about."
  }\n\n## Claims check\n| a | b |\n`;

/** A stand-in for the Claude key store: records what the API asked of it and never holds a real key. */
export function fakeKeys(over: Partial<import("../src/keys.js").AnthropicKeys> = {}): import("../src/keys.js").AnthropicKeys & { saved: string[] } {
  const saved: string[] = [];
  return {
    saved,
    async status() { return { configured: saved.length > 0, lastModified: saved.length ? "2026-12-14T15:00:00.000Z" : null }; },
    async verifyStored() { return { ok: true, message: "The saved key works." }; },
    async verifyAndSave(key: string) { saved.push(key); },
    ...over,
  };
}
