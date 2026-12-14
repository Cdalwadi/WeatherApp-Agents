#!/usr/bin/env node
// Hand a Reddit thread to the cloud Threads list from the terminal (or from a mail rule or script).
//
//   MARKETING_API_URL=https://xxxx.execute-api.us-east-1.amazonaws.com MARKETING_INGEST_KEY=... \
//     node cli/add-thread.mjs https://www.reddit.com/r/weather/comments/abc123/title/ < thread.txt
//
// The thread text is read from the file given with --file, or from standard input. The system never fetches Reddit; it only
// stores what you give it (usernames are removed on the server). It creates a "new" thread and posts nothing anywhere.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export function parseArgs(argv) {
  const out = { url: "", file: "", title: "" };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--file") out.file = argv[++i] ?? "";
    else if (a === "--title") out.title = argv[++i] ?? "";
    else if (!out.url) out.url = a;
  }
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const base = process.env.MARKETING_API_URL;
  const key = process.env.MARKETING_INGEST_KEY;
  if (!args.url || !base || !key) {
    console.error("Usage: MARKETING_API_URL=... MARKETING_INGEST_KEY=... node cli/add-thread.mjs <reddit thread url> [--title \"...\"] [--file thread.txt] (text on stdin if no --file)");
    process.exit(2);
  }
  const excerpt = args.file ? readFileSync(args.file, "utf8") : readFileSync(0, "utf8");
  const res = await fetch(`${base.replace(/\/$/, "")}/ingest/threads`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": key },
    body: JSON.stringify({ url: args.url, title: args.title || undefined, excerpt }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error(`Failed (${res.status}): ${json.error ?? "unknown error"}`);
    process.exit(1);
  }
  console.log(json.duplicate ? `Already in the list: r/${json.thread.subreddit} (${json.thread.id}).` : `Added r/${json.thread.subreddit} thread ${json.thread.id} as new.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await main();
