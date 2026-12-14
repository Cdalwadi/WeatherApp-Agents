import { useState } from "react";
import { api, type Run } from "../api";
import { usd, when } from "../format";
import { useLoad } from "../useLoad";

export function Runs() {
  const { data, error, loading, reload } = useLoad(api.runs);
  const [open, setOpen] = useState<Run>();
  const [openError, setOpenError] = useState<string>();

  async function show(id: string) {
    setOpenError(undefined);
    try { setOpen(await api.run(id)); } catch (e) { setOpenError((e as Error).message); }
  }

  return (
    <div>
      <h2>Runs <button className="link" onClick={() => void reload()}>Refresh</button></h2>
      {error && <p className="error">{error}</p>}
      {loading && !data && <p className="muted">Loading…</p>}
      <table>
        <thead><tr><th>When</th><th>Agent</th><th>How</th><th>Result</th><th>Tokens in / out</th><th>Cost</th></tr></thead>
        <tbody>
          {(data ?? []).map((r) => (
            <tr key={r.id} onClick={() => void show(r.id)} className={open?.id === r.id ? "sel" : ""}>
              <td>{when(r.startedAt)}</td><td>{r.agent}</td><td>{r.trigger}</td>
              <td><span className={`pill ${r.status}`}>{r.status}</span> {r.message}</td>
              <td>{r.usage.inputTokens + r.usage.cacheReadTokens + r.usage.cacheWriteTokens} / {r.usage.outputTokens}</td>
              <td>{usd(r.costUsd)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {(data ?? []).length === 0 && !loading && <p className="muted">No runs yet.</p>}
      {openError && <p className="error">{openError}</p>}
      {open && (
        <article className="card">
          <h3>{open.agent} · {open.id}</h3>
          <p className="meta">{open.model} · cache read {open.usage.cacheReadTokens} · cache write {open.usage.cacheWriteTokens} · drafts: {open.draftIds.length ? open.draftIds.map((id) => <span key={id}><a href={`#inbox/${encodeURIComponent(id)}`}>{id}</a>{" "}</span>) : "none"}</p>
          <pre>{(open.log ?? []).join("\n")}</pre>
        </article>
      )}
    </div>
  );
}
