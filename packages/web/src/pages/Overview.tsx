import { useState } from "react";
import { api } from "../api";
import { threadLink, usd, when } from "../format";
import { useLoad } from "../useLoad";

async function loadAll() {
  const [agents, drafts, threads, spend, key] = await Promise.all([api.agents(), api.drafts(), api.threads(), api.spend(), api.keyStatus()]);
  return { agents, drafts, threads, spend, key };
}

export function Overview() {
  const { data, error, loading, reload } = useLoad(loadAll);
  const [msg, setMsg] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function run(name: string) {
    setBusy(true);
    try {
      await api.runNow(name);
      setMsg(`${name} started. Give it a minute, then refresh.`);
      setTimeout(() => void reload(), 60_000);
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (error) return <p className="error">{error}</p>;
  if (loading && !data) return <p className="muted">Loading…</p>;
  if (!data) return null;
  const waiting = data.drafts.filter((d) => d.status === "draft");
  const newThreads = data.threads.filter((t) => t.status === "new");
  const replies = waiting.filter((d) => d.platform === "reddit");

  return (
    <div>
      <h2>Overview <button className="link" onClick={() => void reload()}>Refresh</button></h2>
      {!data.key.configured && <p className="warn"><strong>No Claude API key is saved.</strong> Agents cannot run until you add one in <a href="#settings">Settings</a>.</p>}
      {data.spend.killSwitch && <p className="warn"><strong>Kill switch is ON.</strong> No agent will call a model until you turn it off on the Spend page.</p>}
      <div className="stats">
        <a className="stat" href="#inbox"><span className="big">{waiting.length}</span><span>drafts to review</span></a>
        <a className="stat" href="#threads"><span className="big">{newThreads.length}</span><span>Reddit threads waiting</span></a>
        <a className="stat" href="#spend"><span className="big">{usd(data.spend.totalUsd)}</span><span>of {usd(data.spend.capUsd)} this month</span></a>
      </div>

      {replies.length > 0 && (
        <article className="card">
          <h3>Replies ready to post</h3>
          <p className="muted">Open the thread, paste the reply, check the subreddit's rules, post it yourself.</p>
          {replies.slice(0, 5).map((d) => (
            <p key={d.id}>
              <a href={`#inbox/${encodeURIComponent(d.id)}`}>{d.title}</a>
              {d.thread && <span className="meta"> · r/{d.thread.subreddit}</span>}
              {threadLink(d) && <> · <a href={threadLink(d)} target="_blank" rel="noopener noreferrer">thread</a></>}
            </p>
          ))}
        </article>
      )}

      <article className="card">
        <h3>Agents</h3>
        <table>
          <thead><tr><th>Agent</th><th>Schedule</th><th>Last run</th><th>This month</th><th /></tr></thead>
          <tbody>
            {data.agents.map((a) => (
              <tr key={a.name}>
                <td><a href="#agents">{a.name}</a></td>
                <td>{a.enabled ? "on" : "off"}</td>
                <td>
                  {a.lastRun ? <><span className={`pill ${a.lastRun.status}`}>{a.lastRun.status}</span> {when(a.lastRun.startedAt)}<br /><small>{a.lastRun.message}</small></> : <span className="muted">never run</span>}
                </td>
                <td>{usd(a.spendUsd)} of {usd(a.monthlyBudgetUsd)}</td>
                <td><button disabled={busy} onClick={() => void run(a.name)}>Run now</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        {msg && <p className="msg">{msg}</p>}
      </article>

      <article className="card">
        <h3>Latest drafts</h3>
        {data.drafts.length === 0 && <p className="muted">No drafts yet. Run an agent above.</p>}
        {data.drafts.slice(0, 8).map((d) => (
          <p key={d.id}>
            <a href={`#inbox/${encodeURIComponent(d.id)}`}>{d.title}</a>
            <span className="meta"> · {d.agent} · {d.status} · {when(d.createdAt)}</span>
            {d.guardrail && !d.guardrail.ok && <span className="flag">Needs a look</span>}
          </p>
        ))}
      </article>
    </div>
  );
}
