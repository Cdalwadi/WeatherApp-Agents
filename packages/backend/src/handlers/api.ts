import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createApiHandler } from "../api.js";
import { EventBridgeScheduler, LambdaInvoker, readSecret } from "../aws.js";
import { Content } from "../content.js";
import { SsmAnthropicKeys } from "../keys.js";
import { DynamoStore } from "../store.js";

const here = dirname(fileURLToPath(import.meta.url));
const env = (k: string) => {
  const v = process.env[k];
  if (!v) throw new Error(`Missing environment variable ${k}`);
  return v;
};

export const handler = createApiHandler({
  store: new DynamoStore(env("TABLE_NAME")),
  content: new Content(join(here, "content")),
  scheduler: new EventBridgeScheduler(),
  invoker: new LambdaInvoker(env("RUNNER_FUNCTION")),
  ingestKey: () => readSecret(env("INGEST_KEY_PARAM")),
  anthropicKeys: new SsmAnthropicKeys(env("ANTHROPIC_KEY_PARAM")),
});
