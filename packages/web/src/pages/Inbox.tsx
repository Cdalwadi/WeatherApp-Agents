import { useEffect, useMemo, useState } from "react";
import { api, type Draft } from "../api";
import { hashParts, replyText, threadLink, when } from "../format";
import { useLoad } from "../useLoad";

const FILTERS: Draft["status"][] = ["draft", "approved", "posted", "rejected"];

export function Inbox() {
  const { data, error, loading, reload } = useLoad(api.drafts);
  const [filter, setFilter] = useState<Draft["status"]>("draft");
  const [selectedId, setSelectedId] = useState<string>();
  const list = useMemo(() => (data ?? []).filter((d) => d.status === filter), [data, filter]);
  const counts = useMemo(() => Object.fromEntries(FILTERS.map((f) => [f, (data ?? []).filter((d) => d.status === f).length])), [data]);
  const selected = list.find((d) => d.id === selectedId) ?? list[0];

  // #inbox/<draft id> opens that draft, on whichever status tab it is in.
  useEffect(() => {
    const open = () => {
      const id = hashParts()[1];
      const found = id ? (data ?? []).find((d) => d.id === id) : undefined;
      if (found) { setFilter(found.status); setSelectedId(found.id); }
    };
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, [data]);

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

  const reply = draft.platform === "reddit" ? replyText(body) : "";
  const thread = threadLink(draft);
  function openAndCopy() {
    // Both in the click itself, so the browser allows the new tab and the clipboard write.
    window.open(thread, "_blank", "noopener,noreferrer");
    void navigator.clipboard.writeText(reply).then(
      () => setMsg("Reply copied and the thread is open. Paste it into the comment box, check the subreddit's rules, and post it yourself."),
      () => setMsg("The thread is open, but the browser would not copy the reply: use “Copy reply only”."),
    );
  }
  async function copyReply() {
    await navigator.clipboard.writeText(reply);
    setMsg("Copied the reply. Post it yourself, from your own account.");
  }

  return (
    <div>
      <input className="titleInput" value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Title" />
      <p className="meta">{draft.id} · {draft.status}{draft.postedUrl ? ` · ${draft.postedUrl}` : ""}</p>
      {thread && (
        <p className="meta">
          Thread: <a href={thread} target="_blank" rel="noopener noreferrer">{draft.thread ? `r/${draft.thread.subreddit} — ${draft.thread.title}` : thread}</a>
        </p>
      )}
      {draft.guardrail && !draft.guardrail.ok && (
        <div className="warn">
          <strong>Claims check flagged this draft</strong>
          <ul>{draft.guardrail.issues.map((i) => <li key={i}>{i}</li>)}</ul>
        </div>
      )}
      <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={26} spellCheck aria-label="Draft" />
      {thread && reply && (
        <div className="actions">
          <button className="primary" disabled={dirty} onClick={openAndCopy}>Open thread and copy reply</button>
          <span className="hint">{dirty ? "Save your edits first." : "Opens Reddit in a new tab and copies the reply. You post it."}</span>
        </div>
      )}
      <div className="actions">
        <button disabled={busy || !dirty} onClick={() => void act({ title, body }, "Saved. The claims check ran again.")}>Save edits</button>
        <button disabled={busy} onClick={() => void copy()}>Copy</button>
        {reply && <button disabled={busy || dirty} onClick={() => void copyReply()}>Copy reply only</button>}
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
