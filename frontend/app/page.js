"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Account from "./components/Account";
import Ask from "./components/Ask";
import Auth from "./components/Auth";
import Compare from "./components/Compare";
import Dashboard, { configureViewer, viewDoc } from "./components/Dashboard";
import Documents from "./components/Documents";
import Extract from "./components/Extract";
import Insights from "./components/Insights";
import Settings from "./components/Settings";
import { Bell, Search, UserMenu } from "./components/Topbar";
import Viewer from "./components/Viewer";
import Visuals from "./components/Visuals";
import { applyAppearance, DEFAULTS, PrefsContext, visibleEvent } from "./components/prefs";
import { api, Empty, Icon, post, put, setCsrf, setUnauthorizedHandler, Spinner, uploadFile } from "./components/ui";

// [key, label, icon, subtitle, adminOnly]
const NAV = [
  ["dashboard", "Dashboard", "home", "Your intelligent document workspace"],
  ["documents", "Documents", "file", "Manage, view and analyse your documents"],
  ["insights", "Insights", "insights", "AI analysis, key metrics and structure"],
  ["ask", "Ask & Reason", "chat", "Get answers, insights, and explanations from your documents"],
  ["visuals", "Visual Intelligence", "chart", "Charts, figures and images understood"],
  ["extract", "Extract", "list", "Validated JSON from invoices and forms"],
  ["compare", "Compare", "compare", "Differences and comparison questions"],
  ["settings", "Settings", "settings", "Personalize your DocMind experience"],
];
const ACCOUNT = ["account", "Account", "user", "Password, two-factor and signed-in devices"]; // opened from the user menu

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
  const LS = "docmind.selected.v2." + user.id; // selections are per account (v2: nothing is auto-selected any more)
  const [docs, setDocs] = useState([]);
  const [pending, setPending] = useState([]); // uploads in flight: {tmp, name, size, pct, error}
  const [sel, setSel] = useState([]);
  const [status, setStatus] = useState(null);
  const [dash, setDash] = useState(null);
  const [offline, setOffline] = useState(false);
  const [view, setViewState] = useState("dashboard");
  const [prefs, setPrefsState] = useState(null); // per-account preferences from Settings; null until loaded
  // every section is a history entry, so the browser's Back/Forward buttons move between sections
  const setView = useCallback((v) => {
    window.history.pushState({ dm: "view", view: v }, "");
    setViewState(v); setViewer(null);
  }, []);
  useEffect(() => {
    window.history.replaceState({ dm: "view", view: "dashboard" }, "");
    const onPop = (e) => {
      if (e.state?.dm === "view") { setViewState(e.state.view); setViewer(null); }
      else window.history.go(1); // popped back past the workspace (e.g. into the sign-in screens): stay put
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const [viewer, setViewer] = useState(null);
  const busy = useRef(false);

  const setPrefs = useCallback(async (patch) => {
    setPrefsState((p) => ({ ...(p || DEFAULTS), ...patch })); // applied instantly, then saved
    try { setPrefsState(await put("/prefs", patch)); } catch { api("/prefs").then(setPrefsState).catch(() => {}); }
  }, []);
  useEffect(() => {
    api("/prefs").then((p) => {
      setPrefsState(p);
      const start = p.landing === "visuals" && !p.visual_ai ? "dashboard" : p.landing;
      window.history.replaceState({ dm: "view", view: start }, ""); setViewState(start);
      if (p.remember_selection) { try { setSel(JSON.parse(localStorage.getItem(LS) || "[]")); } catch {} } // "Remember last selected document"
    }).catch(() => { setPrefsState(DEFAULTS); try { setSel(JSON.parse(localStorage.getItem(LS) || "[]")); } catch {} });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (prefs) applyAppearance(prefs); }, [prefs]);
  useEffect(() => { configureViewer(setViewer, !!prefs?.links_new_tab); }, [prefs?.links_new_tab]);
  const saveSel = (fn) => setSel((s) => { const n = typeof fn === "function" ? fn(s) : fn; localStorage.setItem(LS, JSON.stringify(n)); return n; });

  const refresh = useCallback(async () => {
    try {
      const d = await api("/documents");
      setDocs(d); setOffline(false);
      // documents are never selected for the user; only drop selections of documents that no longer exist
      saveSel((s) => (s.every((i) => d.some((x) => x.id === i)) ? s : s.filter((i) => d.some((x) => x.id === i))));
    } catch { setOffline(true); }
    try { setStatus(await api("/status")); } catch {}
    try { setDash(await api("/dashboard")); } catch {}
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
  const removeMany = async (ids) => {
    const res = await Promise.allSettled(ids.map((id) => api("/documents/" + id, { method: "DELETE" })));
    const gone = ids.filter((_, i) => res[i].status === "fulfilled");
    saveSel((s) => s.filter((x) => !gone.includes(x))); await refresh();
    return ids.length - gone.length; // number that failed
  };
  const toggle = (id) => saveSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const ready = docs.filter((d) => d.status === "ready");
  const selReady = sel.filter((s) => ready.some((d) => d.id === s));
  const cur = NAV.find((n) => n[0] === view) || ACCOUNT;
  const only = (id) => saveSel([id]); // "use just this document" for the tool being opened
  const askQuestion = (q) => { sessionStorage.setItem("docmind.q", q); setView("ask"); };
  const storage = dash?.storage;
  const usedPct = storage?.quota ? Math.min(100, Math.round((storage.used / storage.quota) * 100)) : 0;
  const gb = (b) => (b >= 1073741824 ? (b / 1073741824).toFixed(1) + " GB" : (b / 1048576).toFixed(1) + " MB");
  const signOut = async () => { try { await post("/auth/logout", {}); } catch {} onSignedOut(); };

  if (!prefs) return <div className="auth"><Spinner label="Loading your workspace…" /></div>;
  const events = (dash?.events || []).filter((e) => visibleEvent(e, prefs));
  return (
    <PrefsContext.Provider value={{ prefs, setPrefs, uid: user.id }}>
    <div className="shell">
      <nav className="nav">
        <div className="brand"><div className="logo">D</div><div><b>DocMind</b><small>Document Intelligence</small></div></div>
        {NAV.filter((n) => n[0] !== "visuals" || prefs.visual_ai).map(([k, label, icon]) => (
          <button key={k} className={"nav-item" + (view === k ? " on" : "")} onClick={() => setView(k)} aria-current={view === k ? "page" : undefined}>
            <Icon name={icon} />{label}
          </button>
        ))}
        <div className="nav-foot">
          <div><span className={"dot " + (offline ? "off" : "on")} />{offline ? "Backend offline" : "Backend online"}</div>
          <small>{status?.llm.available ? `Model: ${status.llm.model}` : "No model connected"}</small>
          {storage && (<>
            <small>Storage: {gb(storage.used)}{storage.quota ? ` / ${gb(storage.quota)}` : ""}</small>
            {storage.quota > 0 && <div className="sbar" role="progressbar" aria-valuenow={usedPct} aria-valuemin={0} aria-valuemax={100} aria-label="Storage used"><i style={{ width: Math.max(usedPct, 1) + "%" }} /><span>{usedPct}%</span></div>}
          </>)}
        </div>
      </nav>

      <div className="main">
        <header className="top">
          <div className="top-t"><h1>{cur[1]}</h1><p>{cur[3]}</p></div>
          <Search docs={ready} onOpenDoc={(d) => viewDoc(d.id, 1, d.name)} onAsk={askQuestion} />
          <div className="top-r">
            {active && <span className="proc" role="status"><i />Processing…</span>}
            <Bell events={events} userId={user.id} active={false} />
            <UserMenu user={user} onAccount={() => setView("account")} onSettings={() => setView("settings")} onSignOut={signOut} />
          </div>
        </header>
        {offline && <div className="banner">Cannot reach the DocMind backend. Start it with <code>python run.py</code> — retrying automatically.</div>}
        <div className={"page" + (view === "ask" || view === "visuals" ? " aipage" : "")}>
          {view === "documents" && <Documents docs={docs} pending={pending} sel={sel} toggle={toggle} remove={remove} removeMany={removeMany} upload={upload} go={setView} only={only} />}
          {view === "dashboard" && <Dashboard docs={docs} pending={pending} sel={sel} toggle={toggle} remove={remove} upload={upload}
            go={setView} only={only} openViewer={setViewer} dash={dash} maxMb={status?.max_upload_mb} />}
          {view === "insights" && <Insights ready={ready} openViewer={setViewer} go={setView} />}
          {view === "ask" && <Ask ready={ready} sel={selReady} onSelect={saveSel} go={setView} onSource={setViewer} />}
          {view === "visuals" && !prefs.visual_ai && <Empty icon="chart" title="Visual intelligence is turned off" text="Charts and figures analysis is disabled in your Settings.">
            <button className="btn primary" onClick={() => setView("settings")}>Open Settings</button></Empty>}
          {view === "visuals" && prefs.visual_ai && <Visuals ready={ready} sel={selReady} onSelect={saveSel} openViewer={setViewer} go={setView} />}
          {view === "extract" && <Extract ready={ready} />}
          {view === "compare" && <Compare ready={ready} onSource={setViewer} go={setView} />}
          {view === "account" && <Account user={user} recoveryLeft={recoveryLeft} onChanged={onChanged} onDeleted={onSignedOut} />}
          {view === "settings" && <Settings status={status} onSaved={refresh} admin={user.role === "admin"} prefs={prefs} />}
        </div>
      </div>
      {viewer && <Viewer view={viewer} onClose={() => setViewer(null)} />}
    </div>
    </PrefsContext.Provider>
  );
}
