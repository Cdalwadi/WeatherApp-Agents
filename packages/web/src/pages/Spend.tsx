import { useState } from "react";
import { api } from "../api";
import { monthProgress, usd } from "../format";
import { useLoad } from "../useLoad";

export function SpendPage() {
  const { data, error, loading, reload } = useLoad(api.spend);
  const [cap, setCap] = useState<string>();
  const [msg, setMsg] = useState<string>();

  async function change(patch: { killSwitch?: boolean; monthlyCapUsd?: number }, done: string) {
    try {
      await api.updateSettings(patch);
      setMsg(done);
      await reload();
    } catch (e) {
      setMsg((e as Error).message);
    }
  }

  if (error) return <p className="error">{error}</p>;
  if (loading && !data) return <p className="muted">Loading…</p>;
  if (!data) return null;
  const p = monthProgress(data.totalUsd, data.capUsd);

  return (
    <div>
      <h2>Spend, {data.month}</h2>
      <article className="card">
        <p className="big">{usd(data.totalUsd)} <span className="muted">of {usd(data.capUsd)} monthly cap</span></p>
        <div className="bar"><div className={p > 0.8 ? "fill hot" : "fill"} style={{ width: `${p * 100}%` }} /></div>
        <p className="muted">Claude API cost as the runner counts it from each response's token usage. The bill in the Anthropic console is the source of truth.</p>
        <table>
          <tbody>{Object.entries(data.byAgent).map(([a, v]) => <tr key={a}><td>{a}</td><td>{usd(v)}</td></tr>)}</tbody>
        </table>
      </article>
      <article className="card">
        <h3>Controls</h3>
        <label className="switch">
          <input type="checkbox" checked={data.killSwitch} onChange={(e) => void change({ killSwitch: e.target.checked }, e.target.checked ? "Kill switch on: no agent will call a model." : "Kill switch off.")} />
          <span>Kill switch {data.killSwitch ? "ON: every agent is stopped" : "off"}</span>
        </label>
        <div className="actions">
          <label>Monthly cap (USD) <input type="number" min="0" step="1" value={cap ?? data.capUsd} onChange={(e) => setCap(e.target.value)} /></label>
          <button disabled={cap === undefined || Number(cap) === data.capUsd} onClick={() => void change({ monthlyCapUsd: Number(cap) }, "Cap saved.")}>Save cap</button>
        </div>
        {msg && <p className="msg">{msg}</p>}
      </article>
    </div>
  );
}
