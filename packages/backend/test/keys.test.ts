import { GetParameterCommand, PutParameterCommand } from "@aws-sdk/client-ssm";
import { describe, expect, it } from "vitest";
import { createApiHandler, type ApiEvent } from "../src/api.js";
import { forgetSecret, readSecret } from "../src/aws.js";
import { KeyError, SsmAnthropicKeys, cleanKey, describeApiError, makeCheck } from "../src/keys.js";
import { MemoryStore } from "../src/store.js";
import { fakeKeys, makeContent } from "./helpers.js";

const GOOD = "sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789";

/** An SSM client that keeps one parameter in memory and records every command it was sent. */
function fakeSsm(initial?: string) {
  let value = initial;
  const sent: { name: string; input: Record<string, unknown> }[] = [];
  return {
    sent,
    get value() { return value; },
    async send(cmd: PutParameterCommand | GetParameterCommand) {
      sent.push({ name: cmd.constructor.name, input: cmd.input as unknown as Record<string, unknown> });
      if (cmd instanceof PutParameterCommand) { value = String(cmd.input.Value); return {}; }
      if (cmd instanceof GetParameterCommand) {
        if (value === undefined) { const e = new Error("nope"); e.name = "ParameterNotFound"; throw e; }
        return { Parameter: { Value: cmd.input.WithDecryption ? value : "AQICAH-encrypted-blob", LastModifiedDate: new Date("2026-12-14T15:00:00Z") } };
      }
      throw new Error("unexpected command");
    },
  };
}

describe("cleanKey", () => {
  it("accepts a normal key, trimmed, and refuses everything else", () => {
    expect(cleanKey(`  ${GOOD}\n`)).toBe(GOOD);
    for (const bad of ["", "   ", "sk-ant-short", "sk-proj-abcdefghijklmnopqrstuvwxyz0123456789", `${GOOD} extra`, "sk-ant-admin01-abcdefghijklmnopqrstuvwxyz0123456789", 123, undefined, null]) {
      expect(() => cleanKey(bad)).toThrow(KeyError);
    }
  });
  it("never puts the key in its error message", () => {
    try { cleanKey("sk-ant-bad key with spaces secret"); } catch (e) { expect((e as Error).message).not.toContain("secret"); }
  });
});

describe("the Anthropic check", () => {
  const failing = (e: unknown) => makeCheck(() => ({ models: { list: async () => { throw e; } } }));
  const apiError = (status: number, type: string, message: string) => Object.assign(new Error("x"), { status, error: { error: { type, message } } });

  it("passes a key Anthropic accepts, probing with the key it was given", async () => {
    const seen: string[] = [];
    await makeCheck((k) => { seen.push(k); return { models: { list: async () => ({}) } }; })(GOOD);
    expect(seen).toEqual([GOOD]);
  });
  it("says what Anthropic said when it rejects the key, in a 400", async () => {
    await expect(failing(apiError(401, "authentication_error", "invalid x-api-key"))(GOOD)).rejects.toMatchObject({
      status: 400, message: "Anthropic rejected that key (HTTP 401, authentication_error, invalid x-api-key).",
    });
    await expect(failing(apiError(403, "permission_error", "no access"))(GOOD)).rejects.toMatchObject({ status: 400 });
  });
  it("calls any other failure a 502 'could not check', not a rejection", async () => {
    await expect(failing(apiError(529, "overloaded_error", "Overloaded"))(GOOD)).rejects.toMatchObject({ status: 502 });
    await expect(failing(new Error("socket hang up"))(GOOD)).rejects.toMatchObject({ status: 502 });
  });
  it("keeps the description short and copes with an empty error", () => {
    expect(describeApiError(apiError(401, "authentication_error", "bad key")).length).toBeLessThanOrEqual(200);
    expect(describeApiError(undefined)).toBe("");
  });
});

describe("SsmAnthropicKeys", () => {
  const mk = (ssm: ReturnType<typeof fakeSsm>, check: (k: string) => Promise<void>) => new SsmAnthropicKeys("/p/anthropic", check, ssm as never);

  it("saves only a key Anthropic accepted, and tests the exact key it saves", async () => {
    const ssm = fakeSsm();
    const checked: string[] = [];
    await mk(ssm, async (k) => { checked.push(k); }).verifyAndSave(` ${GOOD} `);
    expect(checked).toEqual([GOOD]);
    expect(ssm.value).toBe(GOOD);
    const put = ssm.sent.find((s) => s.name === "PutParameterCommand")!;
    expect(put.input).toMatchObject({ Name: "/p/anthropic", Type: "SecureString", Overwrite: true });
  });

  it("does not touch the stored key when Anthropic rejects the new one or cannot be reached", async () => {
    for (const status of [400, 502] as const) {
      const ssm = fakeSsm("sk-ant-old-key-aaaaaaaaaaaaaaaaaaaaaaaa");
      await expect(mk(ssm, async () => { throw new KeyError(status, "no"); }).verifyAndSave(GOOD)).rejects.toMatchObject({ status });
      expect(ssm.value).toBe("sk-ant-old-key-aaaaaaaaaaaaaaaaaaaaaaaa");
      expect(ssm.sent.some((s) => s.name === "PutParameterCommand")).toBe(false);
    }
  });

  it("reports whether a key is saved without decrypting it", async () => {
    expect(await mk(fakeSsm(), async () => {}).status()).toEqual({ configured: false, lastModified: null });
    const ssm = fakeSsm(GOOD);
    expect(await mk(ssm, async () => {}).status()).toEqual({ configured: true, lastModified: "2026-12-14T15:00:00.000Z" });
    expect(ssm.sent.every((s) => s.input.WithDecryption === false)).toBe(true);
  });

  it("tests the saved key and says so plainly when there is none or it is bad", async () => {
    forgetSecret("/p/anthropic");
    expect(await mk(fakeSsm(), async () => {}).verifyStored()).toMatchObject({ ok: false, message: "No key is saved yet." });
    forgetSecret("/p/anthropic");
    expect(await mk(fakeSsm(GOOD), async () => {}).verifyStored()).toMatchObject({ ok: true });
    forgetSecret("/p/anthropic");
    const bad = await mk(fakeSsm(GOOD), async () => { throw new KeyError(400, "Anthropic rejected that key."); }).verifyStored();
    expect(bad).toEqual({ ok: false, message: "Anthropic rejected that key." });
  });
});

describe("secret cache", () => {
  it("keeps a secret for five minutes, so a key replaced in the GUI reaches a warm runner soon", async () => {
    forgetSecret("/c/secret");
    const ssm = fakeSsm("one");
    const t0 = 1_000_000;
    expect(await readSecret("/c/secret", ssm as never, t0)).toBe("one");
    await ssm.send(new PutParameterCommand({ Name: "/c/secret", Value: "two" }));
    expect(await readSecret("/c/secret", ssm as never, t0 + 60_000)).toBe("one");
    expect(await readSecret("/c/secret", ssm as never, t0 + 301_000)).toBe("two");
    forgetSecret("/c/secret");
  });
});

describe("Claude key API", () => {
  function setup(keys = fakeKeys()) {
    const handler = createApiHandler({
      store: new MemoryStore(), content: makeContent(), now: () => new Date("2026-12-14T14:00:00Z"), ingestKey: async () => "k", anthropicKeys: keys,
      scheduler: { async getState() { return undefined; }, async update() {} }, invoker: { async runNow() {} },
    });
    const call = async (method: string, path: string, body?: unknown) => {
      const event: ApiEvent = { rawPath: path, requestContext: { http: { method } }, body: body ? JSON.stringify(body) : undefined, headers: {} };
      const r = await handler(event);
      return { status: r.statusCode, text: r.body, json: JSON.parse(r.body) };
    };
    return { keys, call };
  }

  it("reports status, saves a key, and never sends the key back", async () => {
    const t = setup();
    expect((await t.call("GET", "/settings/anthropic-key")).json).toEqual({ configured: false, lastModified: null });
    const put = await t.call("PUT", "/settings/anthropic-key", { key: GOOD });
    expect(put.status).toBe(200);
    expect(put.json).toMatchObject({ configured: true, saved: true });
    expect(put.text).not.toContain(GOOD);
    expect(t.keys.saved).toEqual([GOOD]);
    expect((await t.call("GET", "/settings/anthropic-key")).text).not.toContain(GOOD);
  });

  it("maps a rejected key to 400 and an unreachable Anthropic to 502, without echoing the key", async () => {
    for (const status of [400, 502] as const) {
      const t = setup(fakeKeys({ async verifyAndSave() { throw new KeyError(status, "Could not use that key."); } }));
      const r = await t.call("PUT", "/settings/anthropic-key", { key: GOOD });
      expect(r.status).toBe(status);
      expect(r.text).not.toContain(GOOD);
    }
  });

  it("tests the saved key, and the old settings route still works beside it", async () => {
    const t = setup();
    expect((await t.call("POST", "/settings/anthropic-key/test")).json).toEqual({ ok: true, message: "The saved key works." });
    expect((await t.call("PUT", "/settings", { monthlyCapUsd: 12 })).json.settings.monthlyCapUsd).toBe(12);
    expect((await t.call("DELETE", "/settings/anthropic-key")).status).toBe(404);
  });
});
