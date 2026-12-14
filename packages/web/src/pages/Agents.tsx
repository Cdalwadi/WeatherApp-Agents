import { useState } from "react";
import { api, type Agent } from "../api";
import { describeSchedule, usd, when } from "../format";
import { useLoad } from "../useLoad";

const MODELS = ["claude-haiku-5-5", "claude-sonnet-5-5", "claude-opus-5-5"];

export function Agents() {
  const { data, error, loading, reload, setData } = useLoad(api.agents);
  return (
    <div>
      <h2>Agents</h2>
      <p className="muted">Switching an agent on turns on its EventBridge schedule. A run you start by hand works even while it is off.</p>
      {error && <p className="error">{error}</p>}
      {loading && !data && <p className="muted">Loading…</p>}
      {(data ?? []).map((a) => (
        <AgentCard key={a.name} agent={a} onChange={(next) => setData((cur) => cur?.map((x) => (x.name === next.name ? next : x)))} onReload={() => void reload()} />
      ))}
    </div>
  );
}

function AgentCard({ agent, onChange, onReload }: { agent: Agent; onChange: (a: Agent) => void; onReload: () => void }) {
  const [schedule, setSchedule] = useState(agent.schedule);
  const [budget, setBudget] = useState(String(agent.monthlyBudgetUsd));
  const [extra, setExtra] = useState(agent.extraInstructions);
  const [msg, setMsg] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function save(patch: Parameters<typeof api.updateAgent>[1], done = "Saved.") {
    setBusy(true);
    try {
      onChange(await api.updateAgent(agent.name, patch));
      setMsg(done);
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function runNow() {
    setBusy(true);
    try {
      await api.runNow(agent.name);
      setMsg("Started. Check Runs in a minute, then refresh the Inbox.");
      setTimeout(onReload, 60_000);
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const mismatch = agent.scheduleState && (agent.scheduleState === "ENABLED") !== agent.enabled;

  return (
    <article className="card">
      <div className="cardHead">
        <div>
          <h3>{agent.name}</h3>
          <p className="muted">{agent.description}</p>
        </div>
        <label className="switch">
          <input type="checkbox" checked={agent.enabled} disabled={busy} onChange={(e) => void save({ enabled: e.target.checked }, e.target.checked ? "Switched on." : "Switched off.")} />
          <span>{agent.enabled ? "On" : "Off"}</span>
        </label>
      </div>
      {mismatch && <p className="warn">The schedule in AWS is {agent.scheduleState?.toLowerCase()} but the saved setting says {agent.enabled ? "on" : "off"}. Toggle it again to line them up.</p>}
      <div className="grid">
        <label>Schedule <small>({describeSchedule(schedule)}, {agent.scheduleTimezone})</small>
          <input value={schedule} onChange={(e) => setSchedule(e.target.value)} />
        </label>
        <label>Model
          <select value={agent.model} disabled={busy} onChange={(e) => void save({ model: e.target.value })}>
            {MODELS.map((m) => <option key={m}>{m}</option>)}
          </select>
        </label>
        <label>Monthly budget (USD)
          <input type="number" min="0" step="0.5" value={budget} onChange={(e) => setBudget(e.target.value)} />
        </label>
      </div>
      <label className="block">Extra instructions <small>(added to the agent's prompt from git; for example "focus on wind this week")</small>
        <textarea rows={3} value={extra} onChange={(e) => setExtra(e.target.value)} />
      </label>
      <div className="actions">
        <button disabled={busy || (schedule === agent.schedule && Number(budget) === agent.monthlyBudgetUsd && extra === agent.extraInstructions)}
          onClick={() => void save({ schedule, monthlyBudgetUsd: Number(budget), extraInstructions: extra })}>Save settings</button>
        <button disabled={busy} onClick={() => void runNow()}>Run now</button>
        <span className="muted">This month: {usd(agent.spendUsd)} of {usd(agent.monthlyBudgetUsd)}{agent.precheck ? ` · skips quiet days (${agent.precheck})` : ""}</span>
      </div>
      {agent.lastRun && <p className="meta">Last run {when(agent.lastRun.startedAt)}: {agent.lastRun.status}, {usd(agent.lastRun.costUsd)}. {agent.lastRun.message}</p>}
      {msg && <p className="msg">{msg}</p>}
    </article>
  );
}
