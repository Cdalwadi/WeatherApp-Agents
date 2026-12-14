export const usd = (n: number) => `$${n.toFixed(n < 1 ? 3 : 2)}`;

export function when(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/** A readable summary of an EventBridge expression for the two shapes the agents use. */
export function describeSchedule(expr: string): string {
  const m = /^cron\((\d+) (\d+) \S+ \S+ (\S+) \S+\)$/.exec(expr);
  if (!m) return expr;
  const [, min, hour, dow] = m;
  const t = `${String(hour).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
  return dow === "?" || dow === "*" ? `Every day at ${t}` : `${dow!.split(",").join(", ")} at ${t}`;
}

export function monthProgress(spent: number, cap: number): number {
  return cap <= 0 ? 1 : Math.min(1, spent / cap);
}

/** The "## Reply" section of a Reddit draft: the text a person copies and posts. Empty when there is none. */
export function replyText(body: string): string {
  const m = /^##\s+Reply[^\n]*\n([\s\S]*?)(?=^##\s|(?![\s\S]))/m.exec(body);
  return m ? m[1]!.trim() : "";
}

/** [tab, id] from the address: #inbox/2026-12-14-reddit-reply-x opens that draft. */
export function hashParts(hash = window.location.hash): [string, string] {
  const [tab = "", id = ""] = hash.replace(/^#/, "").split("/");
  return [tab, decodeURIComponent(id)];
}

const THREAD_URL = /^https:\/\/www\.reddit\.com\/r\/[A-Za-z0-9_]{2,21}\/comments\/[a-z0-9]{3,10}\/?/;

/** The Reddit thread a draft answers: the one the system attached, else a valid one named in the draft's frontmatter. */
export function threadLink(draft: { thread?: { url: string }; body: string }): string | undefined {
  if (draft.thread?.url && THREAD_URL.test(draft.thread.url)) return draft.thread.url;
  const m = /^thread:\s*<?(https:\/\/\S+?)>?\s*$/m.exec(draft.body);
  return m && THREAD_URL.test(m[1]!) ? m[1] : undefined;
}
