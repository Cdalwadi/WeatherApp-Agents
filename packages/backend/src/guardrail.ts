import type { Guardrail } from "./types.js";

/**
 * A fast, free check of a draft against brand/claims.md. It catches the phrases that file forbids outright; the model
 * pass (guardrailWithModel) catches what a pattern cannot. A flagged draft is still saved, with its issues, so a person
 * sees both the draft and why it was flagged.
 */
const RULES: { pattern: RegExp; issue: string }[] = [
  { pattern: /\b(instant|instantly|real[- ]?time|live alerts?)\b/i, issue: 'Says "instant" / "real-time" / "live alerts" (alerts are planned from the latest forecast the app has seen).' },
  { pattern: /\b(even if you never open|without (ever )?opening)\b/i, issue: "Claims alerts work without opening the app." },
  { pattern: /(location|data) (never|doesn't|does not) (leaves?|leave) (your|the) phone|we never collect (your )?location/i, issue: "Claims location never leaves the phone." },
  { pattern: /\b(keeps? you safe|prevents? accidents?|saves? lives?|life[- ]?saving)\b/i, issue: "Safety promise." },
  { pattern: /\b(more accurate than|better than|beats)\b/i, issue: "Comparative claim against another app." },
  { pattern: /\bAI\b|\bA\.I\.\b|powered by AI|\bsmart (alerts?|weather|forecast)/i, issue: 'Uses "AI" / "smart" (forbidden by brand/claims.md).' },
  { pattern: /#1\b|top[- ]rated|\b\d[\d,.]*\+? (downloads|reviews|ratings)\b/i, issue: "Ranking, rating or download-count claim." },
  { pattern: /\b(AccuWeather|Weather Channel|Carrot Weather|Dark Sky|Windy\.com|Windy app|Weather Underground|Yahoo Weather)\b/i, issue: "Names a competitor." },
  { pattern: /\b(medical advice|you should see a doctor|treat your)\b/i, issue: "Health advice." },
];

export function checkDraftText(text: string): Guardrail {
  const issues = RULES.filter((r) => r.pattern.test(text)).map((r) => r.issue);
  return { ok: issues.length === 0, issues };
}

export function mergeGuardrails(...parts: Guardrail[]): Guardrail {
  const issues = parts.flatMap((p) => p.issues);
  return { ok: issues.length === 0, issues };
}
