"use client";
import { useEffect, useState } from "react";
import { api, Badge, Card, post } from "./ui";

const EVENTS = {
  signup: "Account created", login: "Signed in", login_failed: "Failed sign-in attempt", mfa_failed: "Wrong two-factor code",
  password_changed: "Password changed", password_reset: "Password reset by email", "2fa_enabled": "Two-factor turned on",
  "2fa_disabled": "Two-factor turned off", reauth_failed: "Failed password confirmation",
};
const when = (ts) => new Date(ts * 1000).toLocaleString();
const device = (ua = "") => {
  const b = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const o = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Mac OS/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
  return o ? `${b} on ${o}` : b;
};

function Msg({ m }) {
  if (!m) return null;
  return <div className={"note " + (m.ok ? "ok" : "bad")} role={m.ok ? "status" : "alert"}>{m.text}</div>;
}

function ChangePassword() {
  const [f, setF] = useState({ current_password: "", new_password: "", again: "" });
  const [m, setM] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    if (f.new_password !== f.again) return setM({ text: "The new passwords don't match." });
    setBusy(true); setM(null);
    try {
      await post("/auth/password/change", { current_password: f.current_password, new_password: f.new_password });
      setF({ current_password: "", new_password: "", again: "" });
      setM({ ok: true, text: "Password updated. Your other devices were signed out." });
    } catch (ex) { setM({ text: ex.message }); }
    setBusy(false);
  };
  return (
    <Card title="Password">
      <form onSubmit={submit}>
        <label className="lbl" htmlFor="cp">Current password</label>
        <input id="cp" className="input" type="password" autoComplete="current-password" required value={f.current_password} onChange={set("current_password")} />
        <label className="lbl" htmlFor="np">New password</label>
        <input id="np" className="input" type="password" autoComplete="new-password" required minLength={10} maxLength={128} value={f.new_password} onChange={set("new_password")} />
        <label className="lbl" htmlFor="np2">Confirm new password</label>
        <input id="np2" className="input" type="password" autoComplete="new-password" required value={f.again} onChange={set("again")} />
        <Msg m={m} />
        <button className="btn primary wide" disabled={busy}>{busy ? "Saving…" : "Change password"}</button>
      </form>
    </Card>
  );
}

function TwoFactor({ user, recoveryLeft, onChanged }) {
  const [step, setStep] = useState("idle"); // idle | password | scan | codes | disable
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [setup, setSetup] = useState(null);
  const [codes, setCodes] = useState([]);
  const [m, setM] = useState(null);
  const [busy, setBusy] = useState(false);
  const reset = () => { setStep("idle"); setPassword(""); setCode(""); setSetup(null); setM(null); };

  const run = (fn) => async (e) => {
    e.preventDefault(); setBusy(true); setM(null);
    try { await fn(); } catch (ex) { setM({ text: ex.message }); }
    setBusy(false);
  };
  const begin = run(async () => { setSetup(await post("/auth/2fa/setup", { password })); setPassword(""); setStep("scan"); });
  const enable = run(async () => { const d = await post("/auth/2fa/enable", { code }); setCodes(d.recovery_codes); setSetup(null); setCode(""); setStep("codes"); await onChanged(); });
  const disable = run(async () => { await post("/auth/2fa/disable", { password, code }); reset(); await onChanged(); setM({ ok: true, text: "Two-factor authentication is off." }); });
  const download = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([`DocMind recovery codes for ${user.email}\nEach code works once.\n\n${codes.join("\n")}\n`], { type: "text/plain" }));
    a.download = "docmind-recovery-codes.txt"; a.click(); URL.revokeObjectURL(a.href);
  };

  return (
    <Card title="Two-factor authentication" action={user.totp_enabled ? <Badge tone="ok">On</Badge> : <Badge tone="warn">Off</Badge>}>
      {step === "idle" && !user.totp_enabled && (<>
        <p className="muted">Require a code from an authenticator app (Google Authenticator, Authy, 1Password…) in addition to your password. Strongly recommended.</p>
        <Msg m={m} />
        <button className="btn primary wide" onClick={() => setStep("password")}>Set up two-factor</button>
      </>)}
      {step === "idle" && user.totp_enabled && (<>
        <p className="muted">Sign-in needs your password and a 6-digit code. You have <b>{recoveryLeft}</b> unused recovery code{recoveryLeft === 1 ? "" : "s"}.</p>
        {recoveryLeft <= 2 && <div className="hint">You're running low on recovery codes. Turn two-factor off and on again to get a fresh set.</div>}
        <Msg m={m} />
        <button className="btn wide" onClick={() => setStep("disable")}>Turn off two-factor</button>
      </>)}

      {step === "password" && (
        <form onSubmit={begin}>
          <p className="muted">Confirm your password to continue.</p>
          <label className="lbl" htmlFor="tp">Password</label>
          <input id="tp" className="input" type="password" autoComplete="current-password" required autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
          <Msg m={m} />
          <div className="row"><button className="btn primary" disabled={busy}>Continue</button><button type="button" className="btn ghost" onClick={reset}>Cancel</button></div>
        </form>
      )}
      {step === "scan" && setup && (
        <form onSubmit={enable}>
          <p className="muted">Scan this QR code with your authenticator app, then enter the 6-digit code it shows.</p>
          <img className="qr" src={setup.qr} alt="Two-factor QR code" />
          <small>Can't scan? Enter this key manually:</small>
          <code className="secret">{setup.secret.match(/.{1,4}/g).join(" ")}</code>
          <label className="lbl" htmlFor="tc">6-digit code</label>
          <input id="tc" className="input code" inputMode="numeric" autoComplete="one-time-code" required maxLength={7} value={code} onChange={(e) => setCode(e.target.value)} />
          <Msg m={m} />
          <div className="row"><button className="btn primary" disabled={busy}>Turn on</button><button type="button" className="btn ghost" onClick={reset}>Cancel</button></div>
        </form>
      )}
      {step === "codes" && (<>
        <div className="note ok">Two-factor is on. Save these recovery codes now — they are shown only once and each works one time if you lose your phone.</div>
        <div className="codes">{codes.map((c) => <code key={c}>{c}</code>)}</div>
        <div className="row">
          <button className="btn" onClick={() => navigator.clipboard?.writeText(codes.join("\n"))}>Copy</button>
          <button className="btn" onClick={download}>Download</button>
          <button className="btn primary" onClick={() => { setCodes([]); reset(); }}>I've saved them</button>
        </div>
      </>)}
      {step === "disable" && (
        <form onSubmit={disable}>
          <p className="muted">Enter your password and a current code (or a recovery code).</p>
          <label className="lbl" htmlFor="dp">Password</label>
          <input id="dp" className="input" type="password" autoComplete="current-password" required autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
          <label className="lbl" htmlFor="dc">Code</label>
          <input id="dc" className="input code" autoComplete="one-time-code" required maxLength={32} value={code} onChange={(e) => setCode(e.target.value)} />
          <Msg m={m} />
          <div className="row"><button className="btn primary" disabled={busy}>Turn off</button><button type="button" className="btn ghost" onClick={reset}>Cancel</button></div>
        </form>
      )}
    </Card>
  );
}

function Sessions() {
  const [list, setList] = useState(null);
  const [m, setM] = useState(null);
  const load = () => api("/auth/sessions").then(setList).catch(() => setList([]));
  useEffect(() => { load(); }, []);
  const others = async () => {
    try { await api("/auth/sessions", { method: "DELETE" }); setM({ ok: true, text: "Signed out of all other devices." }); load(); }
    catch (ex) { setM({ text: ex.message }); }
  };
  return (
    <Card title="Signed-in devices" action={list?.length > 1 && <button className="btn" onClick={others}>Sign out other devices</button>}>
      <Msg m={m} />
      {!list ? <p className="muted">Loading…</p> : (
        <ul className="engine">
          {list.map((s) => (
            <li key={s.id}><span>{device(s.ua)}<small>{s.ip} · last active {when(s.last_seen)}</small></span>{s.current && <Badge tone="ok">This device</Badge>}</li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function Activity() {
  const [list, setList] = useState(null);
  useEffect(() => { api("/auth/activity").then(setList).catch(() => setList([])); }, []);
  return (
    <Card title="Recent security activity">
      {!list ? <p className="muted">Loading…</p> : list.length === 0 ? <p className="muted">Nothing yet.</p> : (
        <ul className="engine">
          {list.map((a, i) => (
            <li key={i}><span>{EVENTS[a.event] || a.event}<small>{a.ip}</small></span><small>{when(a.ts)}</small></li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function DeleteAccount({ user, onDeleted }) {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [m, setM] = useState(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setM(null);
    try { await post("/auth/account/delete", { password, code: user.totp_enabled ? code : null }); onDeleted(); }
    catch (ex) { setM({ text: ex.message }); setBusy(false); }
  };
  return (
    <Card title="Delete account">
      {!open ? (<>
        <p className="muted">Permanently deletes your account and every document, analysis and extraction you uploaded. This cannot be undone.</p>
        <button className="btn danger wide" onClick={() => setOpen(true)}>Delete my account…</button>
      </>) : (
        <form onSubmit={submit}>
          <label className="lbl" htmlFor="xp">Confirm your password</label>
          <input id="xp" className="input" type="password" autoComplete="current-password" required autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
          {user.totp_enabled && (<>
            <label className="lbl" htmlFor="xc">Two-factor code</label>
            <input id="xc" className="input code" autoComplete="one-time-code" required maxLength={32} value={code} onChange={(e) => setCode(e.target.value)} />
          </>)}
          <Msg m={m} />
          <div className="row"><button className="btn danger" disabled={busy}>{busy ? "Deleting…" : "Delete everything"}</button><button type="button" className="btn ghost" onClick={() => setOpen(false)}>Cancel</button></div>
        </form>
      )}
    </Card>
  );
}

export default function Account({ user, recoveryLeft, onChanged, onDeleted }) {
  return (
    <div className="grid-2">
      <div className="stack">
        <Card title="Profile">
          <ul className="engine">
            <li><span>Email</span><b>{user.email}</b></li>
            <li><span>Role</span><Badge tone={user.role === "admin" ? "b" : ""}>{user.role}</Badge></li>
            <li><span>Member since</span><small>{new Date(user.created_at * 1000).toLocaleDateString()}</small></li>
          </ul>
        </Card>
        <ChangePassword />
        <TwoFactor user={user} recoveryLeft={recoveryLeft} onChanged={onChanged} />
      </div>
      <div className="stack">
        <Sessions />
        <Activity />
        <DeleteAccount user={user} onDeleted={onDeleted} />
      </div>
    </div>
  );
}
