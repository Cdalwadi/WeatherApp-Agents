import Anthropic from "@anthropic-ai/sdk";
import { GetParameterCommand, PutParameterCommand, SSMClient } from "@aws-sdk/client-ssm";
import { forgetSecret, readSecret } from "./aws.js";

/**
 * The Claude API key, stored as one SecureString in SSM. The GUI can replace it and test it; nothing here ever returns it,
 * logs it, or puts any part of it in an error message.
 */
export class KeyError extends Error {
  constructor(readonly status: 400 | 502, message: string) { super(message); }
}

export interface AnthropicKeys {
  status(): Promise<{ configured: boolean; lastModified: string | null }>;
  /** Tests the key that is stored now. */
  verifyStored(): Promise<{ ok: boolean; message: string }>;
  /** Checks the format, tests the key with Anthropic, and only then replaces the stored one. Throws KeyError. */
  verifyAndSave(key: string): Promise<void>;
}

/** Trims, and refuses anything that is clearly not a model-API key (including admin keys, which cannot call models). */
export function cleanKey(raw: unknown): string {
  const key = typeof raw === "string" ? raw.trim() : "";
  if (!/^sk-ant-[A-Za-z0-9_-]{20,300}$/.test(key) || key.startsWith("sk-ant-admin")) {
    throw new KeyError(400, "That does not look like a Claude API key. It starts with sk-ant- and has no spaces. Admin keys do not work here.");
  }
  return key;
}

export type KeyCheck = (key: string) => Promise<void>;

/** What Anthropic said, in a few words: its status and error type and message. It never contains the key. */
export function describeApiError(e: unknown): string {
  const err = (e ?? {}) as { status?: number; error?: { error?: { type?: string; message?: string } } };
  const parts = [err.status ? `HTTP ${err.status}` : "", err.error?.error?.type ?? "", err.error?.error?.message ?? ""].filter(Boolean);
  return parts.join(", ").slice(0, 200);
}

/** The slice of the SDK the check uses, so a test can hand it a fake. */
export interface KeyProbe { models: { list(p: { limit: number }): Promise<unknown> } }

/**
 * Asks Anthropic whether the key is valid, by listing one model: free, no model output, and it does not depend on which models
 * the key may use. A 401 or 403 means the key is bad; anything else means we could not tell, which is not the same thing.
 */
export function makeCheck(probe: (key: string) => KeyProbe): KeyCheck {
  return async (key) => {
    try {
      await probe(key).models.list({ limit: 1 });
    } catch (e) {
      const status = (e as { status?: number }).status;
      const why = describeApiError(e);
      if (status === 401 || status === 403) throw new KeyError(400, `Anthropic rejected that key${why ? ` (${why})` : ""}.`);
      throw new KeyError(502, `Could not check the key with Anthropic right now${why ? ` (${why})` : ""}. Nothing was saved; try again in a minute.`);
    }
  };
}

export const checkWithAnthropic: KeyCheck = makeCheck((key) => new Anthropic({ apiKey: key, maxRetries: 0, timeout: 15_000 }));

export class SsmAnthropicKeys implements AnthropicKeys {
  constructor(private name: string, private check: KeyCheck = checkWithAnthropic, private client = new SSMClient({})) {}

  async status() {
    try {
      // WithDecryption is false on purpose: this only asks whether the parameter exists and when it changed.
      const r = await this.client.send(new GetParameterCommand({ Name: this.name, WithDecryption: false }));
      return { configured: !!r.Parameter?.Value, lastModified: r.Parameter?.LastModifiedDate?.toISOString() ?? null };
    } catch (e) {
      if ((e as Error).name === "ParameterNotFound") return { configured: false, lastModified: null };
      throw e;
    }
  }

  async verifyStored() {
    let key: string;
    try {
      key = await readSecret(this.name, this.client);
    } catch {
      return { ok: false, message: "No key is saved yet." };
    }
    try {
      await this.check(key);
      return { ok: true, message: "The saved key works." };
    } catch (e) {
      return { ok: false, message: e instanceof KeyError ? e.message : "Could not test the key." };
    }
  }

  async verifyAndSave(raw: string) {
    const key = cleanKey(raw);
    await this.check(key);
    await this.client.send(new PutParameterCommand({
      Name: this.name, Value: key, Type: "SecureString", Overwrite: true,
      Description: "Claude API key for the WeatherPoint marketing runner (replaced from the GUI)",
    }));
    forgetSecret(this.name);
  }
}
