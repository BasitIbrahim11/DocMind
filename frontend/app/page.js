"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Account from "./components/Account";
import Ask from "./components/Ask";
import Auth from "./components/Auth";
import Compare from "./components/Compare";
import Dashboard from "./components/Dashboard";
import Extract from "./components/Extract";
import Insights from "./components/Insights";
import Settings from "./components/Settings";
import Viewer from "./components/Viewer";
import Visuals from "./components/Visuals";
import { api, Badge, Icon, post, setCsrf, setUnauthorizedHandler, Spinner, uploadFile } from "./components/ui";

// [key, label, icon, subtitle, adminOnly]
const NAV = [
  ["dashboard", "Dashboard", "home", "Overview of your document workspace"],
  ["insights", "Insights", "insights", "AI analysis, key metrics and structure"],
  ["ask", "Ask & Reason", "chat", "Ask anything about your documents"],
  ["visuals", "Visual Intelligence", "chart", "Charts, figures and images understood"],
  ["extract", "Extract", "list", "Validated JSON from invoices and forms"],
  ["compare", "Compare", "compare", "Differences and comparison questions"],
  ["account", "Account", "user", "Password, two-factor and signed-in devices"],
  ["settings", "Settings", "settings", "Model connection and preferences", true],
];

export default function Home() {
  const [session, setSession] = useState({ state: "loading", user: null, recoveryLeft: 0 });
  const [resetToken, setResetToken] = useState(null);

  const loadMe = useCallback(async () => {
    try {
      const d = await api("/auth/me");
      setCsrf(d.csrf);
      setSession({ state: "in", user: d.user, recoveryLeft: d.recovery_codes_left });
    } catch { setSession({ state: "out", user: null, recoveryLeft: 0 }); }
  }, []);

  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("reset");
    if (t) { setResetToken(t); window.history.replaceState(null, "", window.location.pathname); } // keep the token out of history
    setUnauthorizedHandler(() => { setCsrf(""); setSession({ state: "out", user: null, recoveryLeft: 0 }); });
    loadMe();
  }, [loadMe]);

  const signedOut = () => {
    setCsrf(""); sessionStorage.removeItem("docmind.q");
    setSession({ state: "out", user: null, recoveryLeft: 0 });
  };

  if (session.state === "loading") return <div className="auth"><Spinner label="Loading…" /></div>;
  if (session.state === "out" || resetToken)
    return <Auth resetToken={resetToken} onAuthed={() => { setResetToken(null); setSession({ state: "loading" }); loadMe(); }} />;
  return <Workspace key={session.user.id} user={session.user} recoveryLeft={session.recoveryLeft} onChanged={loadMe} onSignedOut={signedOut} />;
}

function Workspace({ user, recoveryLeft, onChanged, onSignedOut }) {
  const LS = "docmind.selected." + user.id; // selections are per account
  const [docs, setDocs] = useState([]);
  const [pending, setPending] = useState([]); // uploads in flight: {tmp, name, size, pct, error}
  const [sel, setSel] = useState([]);
  const [status, setStatus] = useState(null);
  const [offline, setOffline] = useState(false);
  const [view, setView] = useState("dashboard");
  const [viewer, setViewer] = useState(null);
  const known = useRef(null);
  const busy = useRef(false);

  useEffect(() => { try { setSel(JSON.parse(localStorage.getItem(LS) || "[]")); } catch {} }, []);
  const saveSel = (fn) => setSel((s) => { const n = typeof fn === "function" ? fn(s) : fn; localStorage.setItem(LS, JSON.stringify(n)); return n; });

  const refresh = useCallback(async () => {
    try {
      const d = await api("/documents");
      setDocs(d); setOffline(false);
      // every document that becomes ready is selected automatically (once), so all sections can use it
      const ids = d.filter((x) => x.status === "ready").map((x) => x.id);
      if (known.current === null) {
        const stored = JSON.parse(localStorage.getItem(LS) || "null");
        known.current = new Set(ids);
        if (stored === null) saveSel(ids);
        else saveSel(stored.filter((i) => d.some((x) => x.id === i)));
      } else {
        const fresh = ids.filter((i) => !known.current.has(i));
        fresh.forEach((i) => known.current.add(i));
        if (fresh.length) saveSel((s) => [...s, ...fresh]);
        saveSel((s) => s.filter((i) => d.some((x) => x.id === i)));
      }
    } catch { setOffline(true); }
    try { setStatus(await api("/status")); } catch {}
  }, []);

  useEffect(() => { refresh(); }, [refresh]);
  const active = pending.length > 0 || docs.some((d) => d.status === "processing" || d.enriching);
  useEffect(() => {
    const t = setInterval(() => { if (!busy.current) { busy.current = true; refresh().finally(() => (busy.current = false)); } }, active ? 1000 : 6000);
    return () => clearInterval(t);
  }, [active, refresh]);

  const upload = async (files) => {
    const items = files.map((f) => ({ f, tmp: "tmp-" + Math.random().toString(36).slice(2), name: f.name, size: f.size, pct: 0 }));
    setPending((p) => [...p, ...items.map(({ tmp, name, size, pct }) => ({ tmp, name, size, pct }))]);
    await Promise.all(items.map(async (it) => {
      try {
        await uploadFile(it.f, (pct) => setPending((p) => p.map((x) => (x.tmp === it.tmp ? { ...x, pct } : x))));
        await refresh();
        setPending((p) => p.filter((x) => x.tmp !== it.tmp));
      } catch (e) {
        setPending((p) => p.map((x) => (x.tmp === it.tmp ? { ...x, error: e.message } : x)));
        setTimeout(() => setPending((p) => p.filter((x) => x.tmp !== it.tmp)), 6000);
      }
    }));
  };
  const remove = async (id) => {
    await api("/documents/" + id, { method: "DELETE" });
    saveSel((s) => s.filter((x) => x !== id)); refresh();
  };
  const toggle = (id) => saveSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const ready = docs.filter((d) => d.status === "ready");
  const selReady = sel.filter((s) => ready.some((d) => d.id === s));
  const cur = NAV.find((n) => n[0] === view);
  const signOut = async () => { try { await post("/auth/logout", {}); } catch {} onSignedOut(); };

  return (
    <div className="shell">
      <nav className="nav">
        <div className="brand"><div className="logo">D</div><div><b>DocMind</b><small>Document Intelligence</small></div></div>
        {NAV.filter((n) => !n[4] || user.role === "admin").map(([k, label, icon]) => (
          <button key={k} className={"nav-item" + (view === k ? " on" : "")} onClick={() => setView(k)}>
            <Icon name={icon} />{label}
          </button>
        ))}
        <div className="nav-foot">
          <span className={"dot " + (offline ? "off" : "on")} />{offline ? "Backend offline" : "Backend online"}
          <small>{status?.llm.available ? `Model: ${status.llm.model}` : "No model connected"}</small>
          <small className="who" title={user.email}>{user.email}</small>
        </div>
      </nav>

      <div className="main">
        <header className="top">
          <div><h1>{cur[1]}</h1><p>{cur[3]}</p></div>
          <div className="top-r">
            {active && <Badge tone="warn">Processing…</Badge>}
            {selReady.length > 0 && <Badge tone="b">{selReady.length} document{selReady.length > 1 ? "s" : ""} in use</Badge>}
            <label className="btn primary"><Icon name="upload" size={16} />Upload
              <input type="file" hidden multiple accept=".pdf,.png,.jpg,.jpeg,.bmp,.tif,.tiff,.webp,.xps,.epub"
                onChange={(e) => { upload([...e.target.files]); e.target.value = ""; }} /></label>
            <button className="btn" onClick={signOut} title={"Signed in as " + user.email}><Icon name="logout" size={16} />Sign out</button>
          </div>
        </header>
        {offline && <div className="banner">Cannot reach the DocMind backend. Start it with <code>python run.py</code> — retrying automatically.</div>}
        <div className="page">
          {view === "dashboard" && <Dashboard docs={docs} pending={pending} sel={sel} toggle={toggle} remove={remove} upload={upload} go={setView} />}
          {view === "insights" && <Insights ready={ready} sel={selReady} openViewer={setViewer} go={setView} />}
          {view === "ask" && <Ask sel={selReady} go={setView} onSource={setViewer} />}
          {view === "visuals" && <Visuals ready={ready} sel={selReady} openViewer={setViewer} go={setView} />}
          {view === "extract" && <Extract ready={ready} sel={selReady} go={setView} />}
          {view === "compare" && <Compare ready={ready} sel={selReady} onSource={setViewer} go={setView} />}
          {view === "account" && <Account user={user} recoveryLeft={recoveryLeft} onChanged={onChanged} onDeleted={onSignedOut} />}
          {view === "settings" && user.role === "admin" && <Settings status={status} onSaved={refresh} />}
        </div>
      </div>
      {viewer && <Viewer view={viewer} onClose={() => setViewer(null)} />}
    </div>
  );
}
