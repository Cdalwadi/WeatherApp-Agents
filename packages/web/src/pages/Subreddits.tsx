import { useEffect, useState } from "react";
import { api, type Subreddit } from "../api";
import { useLoad } from "../useLoad";

const MENTION: Record<Subreddit["mention"], string> = {
  never: "Never mention the app",
  "when-asked": "Only if the thread asks for an app",
  "when-relevant": "If it truly fits",
};

const localToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

function status(r: Subreddit): string {
  if (r.verified) return `Rules read ${r.checkedOn}; trusted until ${r.trustedUntil}.`;
  if (r.checkedOn) return `Rules read ${r.checkedOn}, over 90 days ago: treated as no mention, no links until you read them again.`;
  return "Rules not read yet: treated as no mention, no links.";
}

export function Subreddits() {
  const { data, error, loading } = useLoad(api.subreddits);
  const [rows, setRows] = useState<Subreddit[]>([]);
  const [dirty, setDirty] = useState(false);
  const [name, setName] = useState("");
  const [msg, setMsg] = useState<string>();
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (data) { setRows(data.subreddits); setDirty(false); } }, [data]);

  const change = (i: number, patch: Partial<Subreddit>) => { setRows((cur) => cur.map((r, j) => (j === i ? { ...r, ...patch } : r))); setDirty(true); };

  function add() {
    const n = name.trim().replace(/^\/?r\//i, "").toLowerCase();
    if (!/^[a-z0-9_]{2,21}$/.test(n)) { setMsg("That is not a subreddit name."); return; }
    if (rows.some((r) => r.name === n)) { setMsg(`r/${n} is already in the list.`); return; }
    setRows((cur) => [...cur, { name: n, mention: "never", links: false, checkedOn: null, notes: "", verified: false, trustedUntil: null }]);
    setName(""); setDirty(true); setMsg(undefined);
  }

  async function save() {
    setBusy(true);
    try {
      const r = await api.saveSubreddits(rows);
      setRows(r.subreddits); setDirty(false);
      setMsg("Saved. The agent and the reply checks use this list from now on.");
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <h2>Subreddits</h2>
      <p className="muted">
        The reddit-reply agent only drafts for subreddits listed here. Read a subreddit's own rules and sidebar yourself, then set the
        day you read them: until you do (and again after 90 days), the app is not mentioned and no link is used there. Only set a
        mention or link option the rules actually allow. A thread in a subreddit that is not listed is skipped. <a href="#instructions/reddit">How this works</a>.
      </p>
      {error && <p className="error">{error}</p>}
      {loading && !data && <p className="muted">Loading…</p>}
      {data?.source === "file" && <p className="hint">This is the starting list from the repo. Saving stores your list in the cloud and it replaces the repo's.</p>}
      {rows.map((r, i) => (
        <article className="card" key={r.name}>
          <div className="cardHead">
            <div>
              <h3>r/{r.name}</h3>
              <p className="meta">{status(r)} <a href={`https://www.reddit.com/r/${r.name}/about/rules`} target="_blank" rel="noopener noreferrer">Open its rules on Reddit</a></p>
            </div>
            <button disabled={busy} onClick={() => { setRows((cur) => cur.filter((_, j) => j !== i)); setDirty(true); }}>Remove</button>
          </div>
          <div className="grid">
            <label>Mention WeatherPoint
              <select value={r.mention} onChange={(e) => change(i, { mention: e.target.value as Subreddit["mention"] })}>
                {Object.entries(MENTION).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <label>Rules last read
              <input type="date" max={localToday()} value={r.checkedOn ?? ""} onChange={(e) => change(i, { checkedOn: e.target.value || null })} />
            </label>
            <label className="switch"><input type="checkbox" checked={r.links} onChange={(e) => change(i, { links: e.target.checked })} /><span>Links are allowed</span></label>
          </div>
          <div className="actions">
            <input placeholder="Notes for yourself and the agent (for example: self-promotion only in the weekly thread)" value={r.notes} maxLength={200} onChange={(e) => change(i, { notes: e.target.value })} />
            <button onClick={() => change(i, { checkedOn: localToday() })}>I read the rules today</button>
          </div>
        </article>
      ))}
      <div className="actions">
        <input placeholder="Add a subreddit, for example weather" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") add(); }} />
        <button onClick={add} disabled={!name.trim()}>Add</button>
        <button disabled={busy || !dirty} onClick={() => void save()}>Save list</button>
        {dirty && <span className="hint">Unsaved changes</span>}
      </div>
      {msg && <p className="msg">{msg}</p>}
    </div>
  );
}
