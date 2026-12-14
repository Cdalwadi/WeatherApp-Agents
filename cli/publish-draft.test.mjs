import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseDraft } from "./publish-draft.mjs";

test("parses a real queue file", () => {
  const f = "queue/2026-12-14-video-script-sticky-air.md";
  const d = parseDraft(readFileSync(new URL(`../${f}`, import.meta.url), "utf8"), f);
  assert.equal(d.agent, "video-script");
  assert.equal(d.slug, "sticky-air");
  assert.equal(d.platform, "tiktok-reels");
  assert.ok(d.title.length > 5 && d.title.length < 120);
  assert.ok(d.body.startsWith("---"));
});

test("works out the agent from the file name when the frontmatter lacks it", () => {
  const d = parseDraft("# Hello\n", "queue/2026-12-20-weather-moment-wind-day.md");
  assert.deepEqual([d.agent, d.slug, d.title], ["weather-moment", "wind-day", "Hello"]);
});

test("refuses a file it cannot attribute to an agent", () => {
  assert.throws(() => parseDraft("hi", "notes.md"), /agent/);
});
