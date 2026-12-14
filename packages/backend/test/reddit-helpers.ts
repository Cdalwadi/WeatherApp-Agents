import type { Content } from "../src/content.js";
import { PRECHECKS } from "../src/prechecks.js";
import type { MemoryStore } from "../src/store.js";

/** Runs the pending-threads precheck the way the runner does, for a content root's reddit-reply agent. */
export const prechecksForTest = (store: MemoryStore, content: Content, now: Date) =>
  PRECHECKS["pending-threads"]!({
    fetchFn: fetch, store, content, now: () => now, cfg: content.config("reddit-reply"),
  });
