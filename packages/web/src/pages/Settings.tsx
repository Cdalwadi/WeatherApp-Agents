import { useState } from "react";
import { api } from "../api";
import { when } from "../format";
import { useLoad } from "../useLoad";

export function Settings() {
  const { data, error, loading, reload } = useLoad(api.keyStatus);
  const [key, setKey] = useState("");
  const [msg, setMsg] = useState<{ text: string; bad?: boolean }>();
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    setMsg(undefined);
    try {
      await api.saveKey(key);
      setKey(""); // the key is not kept in the page once it is saved
      setMsg({ text: "Checked with Anthropic and saved. The runner picks it up within a few minutes." });
      await reload();
    } catch (e) {
      setMsg({ text: (e as Error).message, bad: true });
    } finally {
      setBusy(false);
    }
  }

  async function test() {
    setBusy(true);
    setMsg(undefined);
    try {
      const r = await api.testKey();
      setMsg({ text: r.message, bad: !r.ok });
    } catch (e) {
      setMsg({ text: (e as Error).message, bad: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <h2>Settings</h2>
      <article className="card">
        <h3>Claude API key</h3>
        {error && <p className="error">{error}</p>}
        {loading && !data && <p className="muted">Loading…</p>}
        {data && (
          <p className={data.configured ? "msg" : "error"}>
            {data.configured ? `A key is saved (last changed ${data.lastModified ? when(data.lastModified) : "at an unknown time"}).` : "No key is saved. Agents cannot run."}
          </p>
        )}
        <label>{data?.configured ? "Replace it with a new key" : "Paste a key"}
          <input
            type="password" autoComplete="off" spellCheck={false} placeholder="sk-ant-…" value={key}
            onChange={(e) => setKey(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && key.trim()) void save(); }}
          />
        </label>
        <div className="actions">
          <button className="primary" disabled={busy || !key.trim()} onClick={() => void save()}>Check and save</button>
          <button disabled={busy || !data?.configured} onClick={() => void test()}>Test the saved key</button>
        </div>
        {msg && <p className={msg.bad ? "error" : "msg"}>{msg.text}</p>}
        <p className="hint">
          The key is sent over HTTPS to your own AWS account, tested with Anthropic (a free token-count request), and stored encrypted.
          It is never shown again and nothing is saved if the test fails. Use a key from a dedicated workspace in the Anthropic console
          and set a spend limit there as a backstop to the monthly cap on the Spend page. Admin keys do not work here.
        </p>
      </article>
    </div>
  );
}
