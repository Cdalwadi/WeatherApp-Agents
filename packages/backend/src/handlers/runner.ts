import Anthropic from "@anthropic-ai/sdk";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readSecret } from "../aws.js";
import { Content } from "../content.js";
import { runAgent } from "../runner.js";
import { DynamoStore } from "../store.js";
import type { Trigger } from "../types.js";

const here = dirname(fileURLToPath(import.meta.url));
const env = (k: string) => {
  const v = process.env[k];
  if (!v) throw new Error(`Missing environment variable ${k}`);
  return v;
};

interface RunnerEvent {
  agent: string;
  trigger?: Trigger;
  inputs?: Record<string, unknown>;
}

/** Invoked by EventBridge Scheduler (trigger "schedule") and by the API's Run now button (trigger "manual"). */
export async function handler(event: RunnerEvent) {
  const client = new Anthropic({ apiKey: await readSecret(env("ANTHROPIC_KEY_PARAM")), maxRetries: 2 });
  const run = await runAgent(
    { store: new DynamoStore(env("TABLE_NAME")), content: new Content(join(here, "content")), client },
    { agent: event.agent, trigger: event.trigger === "manual" ? "manual" : "schedule", inputs: event.inputs },
  );
  return { runId: run.id, status: run.status, message: run.message, costUsd: run.costUsd };
}
