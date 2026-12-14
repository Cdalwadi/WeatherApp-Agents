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
