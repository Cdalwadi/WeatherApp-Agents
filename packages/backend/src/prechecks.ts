/**
 * A precheck is plain code that runs before the model. It either says there is nothing to write about (the run is
 * skipped and costs nothing) or hands the agent a short factual summary to write from.
 */
import type { Content } from "./content.js";
import { pendingThreads } from "./reddit.js";
import type { Store } from "./store.js";
import type { AgentConfig, Thread } from "./types.js";

export interface PrecheckResult {
  worthRunning: boolean;
  summary: string;
  /** Reddit threads this run will decide on (set by the pending-threads check only). */
  threads?: Thread[];
}

export interface PrecheckContext {
  fetchFn: typeof fetch;
  store: Store;
  content: Content;
  now: () => Date;
  cfg: AgentConfig;
}

export type Precheck = (ctx: PrecheckContext) => Promise<PrecheckResult>;

/**
 * Weather events that match one of the app's alerts and that are not a tragedy in progress. Tornado, flash flood,
 * hurricane and similar warnings are left out on purpose: a marketing post must never ride on a life-threatening
 * event, and brand/claims.md forbids safety promises.
 */
export const MOMENT_EVENTS = [
  "Wind Advisory", "High Wind Warning", "Wind Chill Advisory", "Wind Chill Warning", "Extreme Cold Warning",
  "Freeze Warning", "Hard Freeze Warning", "Frost Advisory", "Freezing Rain Advisory", "Heat Advisory",
  "Air Quality Alert", "Dense Fog Advisory", "Winter Weather Advisory",
];

interface NwsFeature {
  properties?: { event?: string; areaDesc?: string };
}

export function summarizeAlerts(features: NwsFeature[], minAlerts = 8): PrecheckResult {
  const byEvent = new Map<string, { count: number; areas: string[] }>();
  for (const f of features) {
    const event = f.properties?.event;
    if (!event || !MOMENT_EVENTS.includes(event)) continue;
    const entry = byEvent.get(event) ?? { count: 0, areas: [] };
    entry.count += 1;
    const area = (f.properties?.areaDesc ?? "").split(";")[0]?.trim();
    if (area && entry.areas.length < 3 && !entry.areas.includes(area)) entry.areas.push(area);
    byEvent.set(event, entry);
  }
  const rows = [...byEvent.entries()].sort((a, b) => b[1].count - a[1].count).slice(0, 4);
  const total = rows.reduce((n, [, v]) => n + v.count, 0);
  if (total < minAlerts) {
    return { worthRunning: false, summary: `Only ${total} qualifying active National Weather Service alerts; nothing timely enough.` };
  }
  const lines = rows.map(([event, v]) => `- ${event}: ${v.count} active alerts (for example ${v.areas.join("; ")})`);
  return {
    worthRunning: true,
    summary: `Active National Weather Service alerts right now in the US (source: api.weather.gov):\n${lines.join("\n")}`,
  };
}

export const nwsNotable: Precheck = async ({ fetchFn }) => {
  const ua = process.env.NWS_USER_AGENT ?? "WeatherPointMarketing/1.0 (TRIEAS APPS & MEDIA LLC)";
  const url = "https://api.weather.gov/alerts/active?status=actual&message_type=alert";
  const res = await fetchFn(url, { headers: { "User-Agent": ua, Accept: "application/geo+json" } });
  if (!res.ok) throw new Error(`NWS alerts request failed: HTTP ${res.status}`);
  const json = (await res.json()) as { features?: NwsFeature[] };
  return summarizeAlerts(json.features ?? []);
};

export const PRECHECKS: Record<string, Precheck> = { "nws-notable": nwsNotable, "pending-threads": pendingThreads };
