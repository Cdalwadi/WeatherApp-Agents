import { useEffect, useState } from "react";
import { currentToken, finishLoginIfReturning, logout, startLogin } from "./auth";
import { Agents } from "./pages/Agents";
import { Inbox } from "./pages/Inbox";
import { Runs } from "./pages/Runs";
import { SpendPage } from "./pages/Spend";

const TABS = ["inbox", "agents", "runs", "spend"] as const;
type Tab = (typeof TABS)[number];

function tabFromHash(): Tab {
  const h = window.location.hash.replace("#", "") as Tab;
  return TABS.includes(h) ? h : "inbox";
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
        {tab === "inbox" && <Inbox />}
        {tab === "agents" && <Agents />}
        {tab === "runs" && <Runs />}
        {tab === "spend" && <SpendPage />}
      </main>
    </>
  );
}
