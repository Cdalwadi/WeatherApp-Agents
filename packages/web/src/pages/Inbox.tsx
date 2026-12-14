import { useEffect, useMemo, useState } from "react";
import { api, type Draft } from "../api";
import { when } from "../format";
import { useLoad } from "../useLoad";

const FILTERS: Draft["status"][] = ["draft", "approved", "posted", "rejected"];

export function Inbox() {
  const { data, error, loading, reload } = useLoad(api.drafts);
  const [filter, setFilter] = useState<Draft["status"]>("draft");
  const [selectedId, setSelectedId] = useState<string>();
  const list = useMemo(() => (data ?? []).filter((d) => d.status === filter), [data, filter]);
  const counts = useMemo(() => Object.fromEntries(FILTERS.map((f) => [f, (data ?? []).filter((d) => d.status === f).length])), [data]);
  const selected = list.find((d) => d.id === selectedId) ?? list[0];

  return (
    <div className="split">
      <section className="list">
        <div className="tabs">
          {FILTERS.map((f) => (
            <button key={f} className={f === filter ? "on" : ""} onClick={() => setFilter(f)}>{f} ({counts[f] ?? 0})</button>
          ))}
          <button className="link" onClick={() => void reload()}>Refresh</button>
        </div>
        {error && <p className="error">{error}</p>}
        {loading && !data && <p className="muted">Loading…</p>}
        {!loading && list.length === 0 && <p className="muted">Nothing here.</p>}
        {list.map((d) => (
          <button key={d.id} className={`row ${selected?.id === d.id ? "sel" : ""}`} onClick={() => setSelectedId(d.id)}>
            <span className="title">{d.title}</span>
            <span className="meta">{d.agent} · {d.platform} · {when(d.createdAt)}{d.source === "local" ? " · local" : ""}</span>
            {d.guardrail && !d.guardrail.ok && <span className="flag">Needs a look</span>}
          </button>
        ))}
      </section>
      <section className="detail">
        {selected ? <Editor key={selected.id + selected.updatedAt} draft={selected} onSaved={() => void reload()} /> : <p className="muted">Select a draft.</p>}
      </section>
    </div>
  );
}

function Editor({ draft, onSaved }: { draft: Draft; onSaved: () => void }) {
  const [title, setTitle] = useState(draft.title);
  const [body, setBody] = useState(draft.body);
  const [url, setUrl] = useState(draft.postedUrl ?? "");
  const [msg, setMsg] = useState<string>();
  const [busy, setBusy] = useState(false);
  useEffect(() => { setMsg(undefined); }, [draft.id]);
  const dirty = title !== draft.title || body !== draft.body;

  async function act(patch: Parameters<typeof api.updateDraft>[1], done: string) {
    setBusy(true);
    try {
      await api.updateDraft(draft.id, patch);
      setMsg(done);
      onSaved();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    await navigator.clipboard.writeText(body);
    setMsg("Copied the full draft.");
  }

  return (
    <div>
      <input className="titleInput" value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Title" />
      <p className="meta">{draft.id} · {draft.status}{draft.postedUrl ? ` · ${draft.postedUrl}` : ""}</p>
      {draft.guardrail && !draft.guardrail.ok && (
        <div className="warn">
          <strong>Claims check flagged this draft</strong>
          <ul>{draft.guardrail.issues.map((i) => <li key={i}>{i}</li>)}</ul>
        </div>
      )}
      <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={26} spellCheck aria-label="Draft" />
      <div className="actions">
        <button disabled={busy || !dirty} onClick={() => void act({ title, body }, "Saved. The claims check ran again.")}>Save edits</button>
        <button disabled={busy} onClick={() => void copy()}>Copy</button>
        {draft.status !== "approved" && <button disabled={busy || dirty} onClick={() => void act({ status: "approved" }, "Approved.")}>Approve</button>}
        {draft.status !== "rejected" && <button disabled={busy || dirty} onClick={() => void act({ status: "rejected" }, "Rejected.")}>Reject</button>}
        {draft.status !== "draft" && <button disabled={busy} onClick={() => void act({ status: "draft" }, "Moved back to drafts.")}>Back to draft</button>}
      </div>
      {draft.status !== "posted" && (
        <div className="actions">
          <input placeholder="https:// link to the post (after you post it)" value={url} onChange={(e) => setUrl(e.target.value)} />
          <button disabled={busy || !/^https:\/\//.test(url)} onClick={() => void act({ status: "posted", postedUrl: url }, "Marked as posted.")}>Mark posted</button>
        </div>
      )}
      <p className="hint">Agents only draft. Nothing is ever posted for you: copy it, post it yourself, then mark it posted here.</p>
      {msg && <p className="msg">{msg}</p>}
    </div>
  );
}
