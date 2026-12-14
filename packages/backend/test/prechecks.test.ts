import { describe, expect, it } from "vitest";
import { summarizeAlerts } from "../src/prechecks.js";
import { checkDraftText } from "../src/guardrail.js";

const feat = (event: string, area = "Cook, IL") => ({ properties: { event, areaDesc: area } });

describe("summarizeAlerts", () => {
  it("skips a quiet day", () => {
    expect(summarizeAlerts([feat("Wind Advisory"), feat("Wind Advisory")]).worthRunning).toBe(false);
  });
  it("runs on a widespread qualifying event and ignores life-threatening ones", () => {
    const many = [...Array(9)].map(() => feat("High Wind Warning"));
    const r = summarizeAlerts([...many, ...Array(50).fill(feat("Tornado Warning"))]);
    expect(r.worthRunning).toBe(true);
    expect(r.summary).toContain("High Wind Warning: 9");
    expect(r.summary).not.toMatch(/Tornado/);
  });
});

describe("checkDraftText", () => {
  it("passes plain approved copy", () => {
    expect(checkDraftText("Set a gust alert for windy days. Link in bio.").ok).toBe(true);
  });
  it("flags forbidden claims", () => {
    const g = checkDraftText("Instant alerts keep you safe, better than Windy, #1 rated AI app");
    expect(g.ok).toBe(false);
    expect(g.issues.length).toBeGreaterThanOrEqual(4);
  });
});
