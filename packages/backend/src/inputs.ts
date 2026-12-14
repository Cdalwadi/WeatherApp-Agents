/**
 * The inputs a person may change. Persistent ones (saved per agent from the GUI) are a short list with bounds; a
 * one-off run may also carry a feature and a moment. Anything else is refused, so nothing a request sends can reach a
 * prompt unchecked.
 */
export class InputError extends Error {}

type Spec = { kind: "int"; min: number; max: number } | { kind: "enum"; values: readonly string[] } | { kind: "slug" } | { kind: "text"; max: number };

const PERSISTENT: Record<string, Spec> = {
  count: { kind: "int", min: 1, max: 8 },
  maxThreadsPerRun: { kind: "int", min: 1, max: 10 },
  maxDraftsPerDay: { kind: "int", min: 1, max: 10 },
  platform: { kind: "enum", values: ["tiktok", "reels", "both"] },
};
const ONE_OFF: Record<string, Spec> = {
  ...PERSISTENT,
  feature: { kind: "slug" },
  moment: { kind: "text", max: 200 },
};

function check(name: string, v: unknown, spec: Spec): number | string {
  switch (spec.kind) {
    case "int": {
      const n = Number(v);
      if (!Number.isInteger(n) || n < spec.min || n > spec.max) throw new InputError(`${name} must be a whole number from ${spec.min} to ${spec.max}`);
      return n;
    }
    case "enum":
      if (typeof v !== "string" || !spec.values.includes(v)) throw new InputError(`${name} must be one of ${spec.values.join(", ")}`);
      return v;
    case "slug":
      if (typeof v !== "string" || !/^[a-z0-9][a-z0-9-]{0,40}$/.test(v)) throw new InputError(`${name} must be a short kebab-case name`);
      return v;
    case "text": {
      if (typeof v !== "string") throw new InputError(`${name} must be text`);
      return v.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, spec.max);
    }
  }
}

/** Validates inputs from the API. Empty strings are dropped. Unknown names are an error, not ignored. */
export function sanitizeInputs(raw: unknown, oneOff: boolean): Record<string, number | string> {
  if (raw === undefined || raw === null) return {};
  if (typeof raw !== "object" || Array.isArray(raw)) throw new InputError("inputs must be an object");
  const allowed = oneOff ? ONE_OFF : PERSISTENT;
  const out: Record<string, number | string> = {};
  for (const [name, v] of Object.entries(raw)) {
    const spec = allowed[name];
    if (!spec) throw new InputError(`Unknown input "${name}"`);
    if (v === "" || v === null || v === undefined) continue;
    const value = check(name, v, spec);
    if (value !== "") out[name] = value;
  }
  return out;
}
