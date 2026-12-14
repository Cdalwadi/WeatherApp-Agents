#!/usr/bin/env node
// Publish a draft written locally (queue/*.md, for example by /run-agent) to the cloud Inbox.
//
//   MARKETING_API_URL=https://xxxx.execute-api.us-east-1.amazonaws.com \
//   MARKETING_INGEST_KEY=... node cli/publish-draft.mjs queue/2026-12-14-video-script-sticky-air.md
//
// It only creates a draft (status "draft"); nothing is ever posted anywhere.
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { pathToFileURL } from "node:url";

export function parseDraft(markdown, filename) {
  const fm = /^---\n([\s\S]*?)\n---\n/.exec(markdown);
  const meta = {};
  for (const line of (fm?.[1] ?? "").split("\n")) {
    const m = /^([a-z_]+):\s*(.*?)\s*(#.*)?$/.exec(line);
    if (m) meta[m[1]] = m[2];
  }
  const name = basename(filename, ".md");
  const nameMatch = /^\d{4}-\d{2}-\d{2}-([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(name);
  const agent = meta.agent || (nameMatch ? agentFromName(nameMatch[1]) : "");
  if (!agent) throw new Error(`No "agent:" in the frontmatter of ${filename}`);
  const slug = name.replace(/^\d{4}-\d{2}-\d{2}-/, "").replace(new RegExp(`^${agent}-`), "") || name;
  const hook = /## Hook options\s+1\.\s+(.+)/.exec(markdown)?.[1]?.trim();
  const heading = /^#\s+(.+)$/m.exec(markdown)?.[1]?.trim();
  return {
    agent,
    slug,
    title: hook || heading || slug,
    platform: meta.platform && meta.platform !== "<" ? meta.platform.split(/\s/)[0] : "tiktok-reels",
    body: markdown,
  };
}

function agentFromName(rest) {
  // "video-script-sticky-air" -> "video-script"; the known agents are checked longest first.
  const known = ["video-script", "weather-moment", "reddit-listening"];
  return known.find((k) => rest === k || rest.startsWith(`${k}-`)) ?? "";
}

async function main() {
  const [file] = process.argv.slice(2);
  const url = process.env.MARKETING_API_URL;
  const key = process.env.MARKETING_INGEST_KEY;
  if (!file || !url || !key) {
    console.error("Usage: MARKETING_API_URL=... MARKETING_INGEST_KEY=... node cli/publish-draft.mjs queue/<file>.md");
    process.exit(2);
  }
  const draft = parseDraft(readFileSync(file, "utf8"), file);
  const res = await fetch(`${url.replace(/\/$/, "")}/ingest/drafts`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": key },
    body: JSON.stringify(draft),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error(`Failed (${res.status}): ${json.error ?? "unknown error"}`);
    process.exit(1);
  }
  console.log(`Published ${json.draft.id} to the Inbox as a draft.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await main();
