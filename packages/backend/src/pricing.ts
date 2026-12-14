import type { Usage } from "./types.js";

/** USD per million tokens. Cache writes cost 1.25x input; cache reads are listed per model. */
interface Price {
  input: number;
  output: number;
  cacheRead: number;
}

const PRICES: Record<string, Price> = {
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1 },
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2 },
};

/** A model we do not know is billed at the dearest known rate, so a cap errs on the safe side. */
const FALLBACK: Price = { input: 4, output: 20, cacheRead: 0.4 };

export function costUsd(model: string, usage: Usage): number {
  const p = PRICES[model] ?? FALLBACK;
  const dollars =
    (usage.inputTokens * p.input +
      usage.outputTokens * p.output +
      usage.cacheReadTokens * p.cacheRead +
      usage.cacheWriteTokens * p.input * 1.25) /
    1_000_000;
  return Math.round(dollars * 1e6) / 1e6;
}

export function addUsage(a: Usage, b: Usage): Usage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
    cacheWriteTokens: a.cacheWriteTokens + b.cacheWriteTokens,
  };
}
