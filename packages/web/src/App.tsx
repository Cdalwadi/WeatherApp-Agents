import { useEffect, useState } from "react";
import { currentToken, finishLoginIfReturning, logout, startLogin } from "./auth";
import { hashParts } from "./format";
import { Agents } from "./pages/Agents";
import { Inbox } from "./pages/Inbox";
import { Instructions } from "./pages/Instructions";
import { Overview } from "./pages/Overview";
import { Runs } from "./pages/Runs";
import { Settings } from "./pages/Settings";
import { Threads } from "./pages/Threads";
import { SpendPage } from "./pages/Spend";
import { Subreddits } from "./pages/Subreddits";

const TABS = ["overview", "inbox", "threads", "subreddits", "agents", "runs", "spend", "settings", "instructions"] as const;
type Tab = (typeof TABS)[number];

function tabFromHash(): Tab {
  const h = hashParts()[0] as Tab;
  return TABS.includes(h) ? h : "overview";
}

export function App() {
  const [tab, setTab] = useState<Tab>(tabFromHash());
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    finishLoginIfReturning()
      .then(() => (currentToken() ? setReady(true) : startLogin()))
      .catch((e: Error) => setError(e.message));
    const onHash = () => setTab(tabFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  if (error) return <main className="center"><p className="error">{error}</p><button onClick={() => void startLogin()}>Sign in</button></main>;
  if (!ready) return <main className="center"><p>Signing in…</p></main>;

  return (
    <>
      <header>
        <strong>WeatherPoint marketing</strong>
        <nav>
          {TABS.map((t) => (
            <a key={t} href={`#${t}`} className={t === tab ? "active" : ""}>{t[0]!.toUpperCase() + t.slice(1)}</a>
          ))}
        </nav>
        <button className="link" onClick={() => void logout()}>Sign out</button>
      </header>
      <main>
        {tab === "overview" && <Overview />}
        {tab === "inbox" && <Inbox />}
        {tab === "threads" && <Threads />}
        {tab === "subreddits" && <Subreddits />}
        {tab === "agents" && <Agents />}
        {tab === "runs" && <Runs />}
        {tab === "spend" && <SpendPage />}
        {tab === "settings" && <Settings />}
        {tab === "instructions" && <Instructions />}
      </main>
    </>
  );
}
