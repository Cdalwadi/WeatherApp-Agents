import { useMemo, useState } from "react";
import { api, type Thread } from "../api";
import { when } from "../format";
import { useLoad } from "../useLoad";

const FILTERS: Thread["status"][] = ["new", "drafted", "skipped", "dismissed"];

export function Threads() {
  const { data, error, loading, reload } = useLoad(api.threads);
  const [filter, setFilter] = useState<Thread["status"]>("new");
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [excerpt, setExcerpt] = useState("");
  const [msg, setMsg] = useState<string>();
  const [busy, setBusy] = useState(false);
  const list = useMemo(() => (data ?? []).filter((t) => t.status === filter), [data, filter]);
  const counts = useMemo(() => Object.fromEntries(FILTERS.map((f) => [f, (data ?? []).filter((t) => t.status === f).length])), [data]);

  async function add() {
    setBusy(true);
    try {
      const r = await api.addThread({ url, title: title || undefined, excerpt });
      setMsg(r.duplicate ? "That thread is already in the list." : "Added. Press “Draft replies now”, or wait for the daily run.");
      if (!r.duplicate) { setUrl(""); setTitle(""); setExcerpt(""); }
      await reload();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function draftNow() {
    setBusy(true);
    try {
      await api.runNow("reddit-reply");
      setMsg("Started. Check Runs in a minute, then refresh here and the Inbox.");
      setTimeout(() => void reload(), 60_000);
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function setStatus(t: Thread, status: "dismissed" | "new") {
    try {
      await api.setThreadStatus(t.id, status);
      await reload();
    } catch (e) {
      setMsg((e as Error).message);
    }
  }

  return (
    <div>
      <h2>Reddit threads</h2>
      <p className="muted">
        Paste a thread you think is worth answering. The system never reads Reddit itself: you paste the link and the text, the
        agent decides whether a reply would help, and drafts land in the Inbox for you to edit and post from your own account.
        Only subreddits on the <a href="#subreddits">Subreddits</a> page are drafted for. Threads are deleted after 30 days. <a href="#instructions/reddit">How this works</a>.
      </p>
      <article className="card">
        <label>Thread link
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.reddit.com/r/weather/comments/abc123/…" />
        </label>
        <label className="block">Title (optional)
          <input value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className="block">Post text, and any comment worth answering
          <textarea value={excerpt} onChange={(e) => setExcerpt(e.target.value)} rows={8} />
        </label>
        <div className="actions">
          <button disabled={busy || !url || excerpt.trim().length < 20} onClick={() => void add()}>Add thread</button>
          <button disabled={busy || counts.new === 0} onClick={() => void draftNow()}>Draft replies now</button>
          <span className="hint">Usernames are removed from what you paste before it is saved.</span>
        </div>
        {msg && <p className="msg">{msg}</p>}
      </article>

      <div className="tabs">
        {FILTERS.map((f) => (
          <button key={f} className={f === filter ? "on" : ""} onClick={() => setFilter(f)}>{f} ({counts[f] ?? 0})</button>
        ))}
        <button className="link" onClick={() => void reload()}>Refresh</button>
      </div>
      {error && <p className="error">{error}</p>}
      {loading && !data && <p className="muted">Loading…</p>}
      {!loading && list.length === 0 && <p className="muted">Nothing here.</p>}
      {list.map((t) => (
        <article className="card" key={t.id}>
          <div className="cardHead">
            <div>
              <h3>{t.title}</h3>
              <p className="meta">
                r/{t.subreddit} · added {when(t.createdAt)} · {" "}
                <a href={t.url} target="_blank" rel="noopener noreferrer">open on Reddit</a>
              </p>
            </div>
            {t.status === "new" && <button disabled={busy} onClick={() => void setStatus(t, "dismissed")}>Dismiss</button>}
            {(t.status === "skipped" || t.status === "dismissed") && <button disabled={busy} onClick={() => void setStatus(t, "new")}>Put back in the queue</button>}
          </div>
          {t.note && <p className="meta">{t.note}{t.draftId && <> <a href={`#inbox/${encodeURIComponent(t.draftId)}`}>Open the reply draft</a></>}</p>}
          <details><summary className="meta">What you pasted</summary><pre>{t.excerpt}</pre></details>
        </article>
      ))}
    </div>
  );
}
