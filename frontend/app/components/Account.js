"use client";
import { useEffect, useState } from "react";
import { api, Icon, post } from "./ui";

const EVENTS = {
  signup: "Account created", login: "Signed in", login_failed: "Failed sign-in attempt", mfa_failed: "Wrong two-factor code",
  password_changed: "Password changed", password_reset: "Password reset by email", "2fa_enabled": "Two-factor turned on",
  "2fa_disabled": "Two-factor turned off", reauth_failed: "Failed password confirmation", profile_updated: "Profile updated",
};
const when = (ts) => new Date(ts * 1000).toLocaleString("en-US");
const day = (ts) => new Date(ts * 1000).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
const device = (ua = "") => {
  const b = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const o = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Mac OS/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
  return [b, o ? `${b} on ${o}` : b];
};
const initials = (u) => (u.name || u.email).split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join("") || "U";

function Msg({ m }) {
  if (!m) return null;
  return <div className={"note " + (m.ok ? "ok" : "bad")} role={m.ok ? "status" : "alert"}>{m.text}</div>;
}

function Head({ icon, title, sub, right, tone = "" }) {
  return (
    <header className={"ac-h " + tone}>
      <i><Icon name={icon} size={22} /></i>
      <div><h2>{title}</h2><p>{sub}</p></div>
      {right && <div className="ac-hr">{right}</div>}
    </header>
  );
}

function Profile({ user, onChanged }) {
  const [edit, setEdit] = useState(false);
  const [f, setF] = useState({ name: "" });
  const [m, setM] = useState(null);
  const [busy, setBusy] = useState(false);
  const open = () => { setF({ name: user.name || "" }); setM(null); setEdit(true); };
  const save = async (e) => {
    e.preventDefault(); setBusy(true); setM(null);
    try { await post("/auth/profile", { name: f.name }); await onChanged(); setEdit(false); } catch (ex) { setM({ text: ex.message }); }
    setBusy(false);
  };
  return (
    <section className="ac-card">
      <Head icon="user" title="Profile Overview" sub="Your account information and role details."
        right={!edit && <button className="ac-btn" onClick={open}><Icon name="pencil" size={15} />Edit profile</button>} />
      <hr />
      {edit ? (
        <form className="ac-edit" onSubmit={save}>
          <label className="lbl" htmlFor="pn">Full name</label>
          <input id="pn" className="input" required maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <small>You can sign in with your email or this name.</small>
          <Msg m={m} />
          <div className="row"><button className="btn primary" disabled={busy}>{busy ? "Saving…" : "Save changes"}</button><button type="button" className="btn ghost" onClick={() => setEdit(false)}>Cancel</button></div>
        </form>
      ) : (
        <div className="ac-prof">
          <div className="ac-pl">
            <div className="ac-id">
              <span className="ac-av"><b>{initials(user)}</b></span>
              <div>
                <h3>{user.name || user.email}</h3>
                <p>{user.email}</p>
                <span className={"ac-role" + (user.role === "admin" ? "" : " u")}>{user.role === "admin" ? "Admin" : "User"}</span>
              </div>
            </div>
            <div className="ac-meta">
              <div><i><Icon name="calendar" size={20} /></i><span>Member since<b>{day(user.created_at)}</b></span></div>
              <div><i className="g"><span /></i><span>Account status<b className="ok">Active</b></span></div>
            </div>
          </div>
          <aside className="ac-part">
            <svg viewBox="0 0 90 60" width="90" height="60" fill="none" aria-hidden="true">
              <path d="M12 14l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" fill="#6b6bf5" /><path d="M24 40l1.5 3.5 3.5 1.5-3.5 1.5L24 50l-1.5-3.5L19 45l3.5-1.5z" fill="#6b6bf5" opacity=".7" />
              <rect x="38" y="6" width="34" height="46" rx="7" fill="#c9cdfb" /><rect x="30" y="12" width="36" height="46" rx="8" fill="#5b62f0" />
              <path d="M48 28v14 M42 36l6 6 6-6" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <b>Part of DocMind</b><span>Turn your documents into actionable insights.</span>
          </aside>
        </div>
      )}
    </section>
  );
}

function Security({ user, recoveryLeft, sessions, activity, jump, onPasswordChanged }) {
  const [pw, setPw] = useState(false);
  const changed = activity?.find((a) => a.event === "password_changed" || a.event === "password_reset");
  const n = sessions?.length ?? 0;
  const tiles = [
    ["lock", "g", "Password", <span className="ac-pill ok">Password set</span>, changed ? `Last changed ${day(changed.ts)} · Change` : "Never changed · Change", "ac-pass"],
    ["shield", "o", "Two-factor authentication", <span className={"ac-pill " + (user.totp_enabled ? "ok" : "warn")}>{user.totp_enabled ? "On" : "Off"}</span>,
      user.totp_enabled ? `${recoveryLeft} recovery code${recoveryLeft === 1 ? "" : "s"} left` : "Add an extra layer of security", "ac-2fa"],
    ["laptop", "b", "Active devices", <span className="ac-pill b">{n} active device{n === 1 ? "" : "s"}</span>, "Manage your signed-in devices", "ac-dev"],
    ["clock", "p", "Recent security events", <span className="ac-pill b">{activity?.length ?? 0} recent event{activity?.length === 1 ? "" : "s"}</span>, "View your account activity", "ac-act"],
  ];
  return (
    <section className="ac-card">
      <Head icon="shield" title="Account Security" sub="Overview of your security settings and account activity." />
      <div className="ac-tiles">
        {tiles.map(([ic, tone, t, badge, sub, id]) => (
          <button key={t} className={"ac-tile" + (id === "ac-pass" && pw ? " on" : "")} aria-expanded={id === "ac-pass" ? pw : undefined}
            onClick={() => (id === "ac-pass" ? setPw(!pw) : jump(id))}>
            <i className={tone}><Icon name={ic} size={24} /></i>
            <div><b>{t}</b>{badge}<small>{sub}</small></div>
          </button>
        ))}
      </div>
      {pw && <ChangePassword onDone={onPasswordChanged} onClose={() => setPw(false)} />}
    </section>
  );
}

function PwField({ id, label, value, onChange, auto, min }) {
  const [show, setShow] = useState(false);
  return (
    <>
      <label className="lbl" htmlFor={id}>{label}</label>
      <div className="ac-pw">
        <input id={id} className="input" type={show ? "text" : "password"} autoComplete={auto} required minLength={min} maxLength={128} value={value} onChange={onChange} />
        <button type="button" aria-label={show ? "Hide password" : "Show password"} onClick={() => setShow(!show)}><Icon name={show ? "eye" : "eyeoff"} size={19} /></button>
      </div>
    </>
  );
}

function ChangePassword({ onDone, onClose }) {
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
      setM({ ok: true, text: "Password updated. Your other devices were signed out." }); onDone();
    } catch (ex) { setM({ text: ex.message }); }
    setBusy(false);
  };
  return (
    <div className="ac-pwpanel" id="ac-pass">
      <div className="ac-pwhead"><b>Change password</b><button type="button" className="ac-btn" onClick={onClose}>Close</button></div>
      <form onSubmit={submit}>
        <PwField id="cp" label="Current password" auto="current-password" value={f.current_password} onChange={set("current_password")} />
        <PwField id="np" label="New password" auto="new-password" min={8} value={f.new_password} onChange={set("new_password")} />
        <PwField id="np2" label="Confirm new password" auto="new-password" value={f.again} onChange={set("again")} />
        <Msg m={m} />
        <div className="ac-pwfoot">
          <p><Icon name="shield" size={20} />Use at least 8 characters, with an uppercase letter and a number.</p>
          <button className="ac-primary" disabled={busy}>{busy ? "Saving…" : "Change password"}</button>
        </div>
      </form>
    </div>
  );
}

function Devices({ sessions, reload, forceOpen }) {
  const [manage, setManage] = useState(false);
  const [m, setM] = useState(null);
  useEffect(() => { if (forceOpen) setManage(true); }, [forceOpen]);
  const others = async () => {
    try { await api("/auth/sessions", { method: "DELETE" }); setM({ ok: true, text: "Signed out of all other devices." }); reload(); }
    catch (ex) { setM({ text: ex.message }); }
  };
  return (
    <section className="ac-card" id="ac-dev">
      <Head icon="laptop" title="Signed-in devices" sub="These are the devices currently signed in to your account."
        right={<button className="ac-btn" onClick={() => setManage(!manage)}><Icon name="settings" size={15} />Manage devices</button>} />
      {manage && (
        <div className="ac-manage">
          <span>{sessions?.length > 1 ? "Sign out everywhere except this device." : "This is your only signed-in device."}</span>
          <button className="btn danger" disabled={!(sessions?.length > 1)} onClick={others}>Sign out other devices</button>
        </div>
      )}
      <Msg m={m} />
      {!sessions ? <p className="muted">Loading…</p> : (
        <ul className="ac-devs">
          {sessions.map((s) => {
            const [b, label] = device(s.ua);
            return (
              <li key={s.id}>
                <span className={"ac-br " + b.toLowerCase()}>{b === "Chrome" ? <i /> : <Icon name="laptop" size={20} />}</span>
                <div><b>{label}</b><small>{s.ip} · last active {when(s.last_seen)}</small></div>
                {s.current && <span className="ac-pill ok">This device</span>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function Activity({ activity }) {
  const [all, setAll] = useState(false);
  const list = activity ? (all ? activity : activity.slice(0, 2)) : null;
  return (
    <section className="ac-card" id="ac-act">
      <Head icon="clock" title="Recent security activity" sub="The latest activity on your account."
        right={activity?.length > 2 && <button className="ac-btn" onClick={() => setAll(!all)}>{all ? "Show less" : "View all activity"}{!all && <Icon name="arrow" size={14} />}</button>} />
      {!list ? <p className="muted">Loading…</p> : list.length === 0 ? <p className="muted">Nothing yet.</p> : (
        <ul className="ac-tl">
          {list.map((a, i) => (
            <li key={i}><i /><div><b>{EVENTS[a.event] || a.event}</b><small>{a.ip}</small></div><time>{when(a.ts)}</time></li>
          ))}
        </ul>
      )}
    </section>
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
    <section className="ac-card" id="ac-2fa">
      <Head icon="shield" title="Two-factor authentication" sub="Require a code from an authenticator app in addition to your password."
        right={<span className={"ac-pill " + (user.totp_enabled ? "ok" : "warn")}>{user.totp_enabled ? "On" : "Off"}</span>} />
      {step === "idle" && !user.totp_enabled && (
        <div className="ac-2fa">
          <i><Icon name="phone" size={26} /></i>
          <div><b>Add an extra layer of security</b><span>Use an authenticator app (Google Authenticator, Authy, 1Password, etc.) to protect your account from unauthorized access.</span></div>
          <button className="ac-primary" onClick={() => setStep("password")}>Set up two-factor</button>
        </div>
      )}
      {step === "idle" && user.totp_enabled && (
        <div className="ac-2fa">
          <i><Icon name="shield" size={26} /></i>
          <div><b>Two-factor is on</b><span>Sign-in needs your password and a 6-digit code. You have <b>{recoveryLeft}</b> unused recovery code{recoveryLeft === 1 ? "" : "s"}.{recoveryLeft <= 2 && " You're running low — turn two-factor off and on again for a fresh set."}</span></div>
          <button className="ac-btn" onClick={() => setStep("disable")}>Turn off two-factor</button>
        </div>
      )}
      {step === "idle" && <Msg m={m} />}

      {step === "password" && (
        <form className="ac-form" onSubmit={begin}>
          <p className="muted">Confirm your password to continue.</p>
          <label className="lbl" htmlFor="tp">Password</label>
          <input id="tp" className="input" type="password" autoComplete="current-password" required autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
          <Msg m={m} />
          <div className="row"><button className="btn primary" disabled={busy}>Continue</button><button type="button" className="btn ghost" onClick={reset}>Cancel</button></div>
        </form>
      )}
      {step === "scan" && setup && (
        <form className="ac-form" onSubmit={enable}>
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
      {step === "codes" && (
        <div className="ac-form">
          <div className="note ok">Two-factor is on. Save these recovery codes now — they are shown only once and each works one time if you lose your phone.</div>
          <div className="codes">{codes.map((c) => <code key={c}>{c}</code>)}</div>
          <div className="row">
            <button className="btn" onClick={() => navigator.clipboard?.writeText(codes.join("\n"))}>Copy</button>
            <button className="btn" onClick={download}>Download</button>
            <button className="btn primary" onClick={() => { setCodes([]); reset(); }}>I've saved them</button>
          </div>
        </div>
      )}
      {step === "disable" && (
        <form className="ac-form" onSubmit={disable}>
          <p className="muted">Enter your password and a current code (or a recovery code).</p>
          <label className="lbl" htmlFor="dp">Password</label>
          <input id="dp" className="input" type="password" autoComplete="current-password" required autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
          <label className="lbl" htmlFor="dc">Code</label>
          <input id="dc" className="input code" autoComplete="one-time-code" required maxLength={32} value={code} onChange={(e) => setCode(e.target.value)} />
          <Msg m={m} />
          <div className="row"><button className="btn primary" disabled={busy}>Turn off</button><button type="button" className="btn ghost" onClick={reset}>Cancel</button></div>
        </form>
      )}
    </section>
  );
}

function Danger({ user, onDeleted }) {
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
    <section className="ac-card ac-danger">
      <Head tone="bad" icon="alert" title="Danger zone" sub="Permanently delete your account and all associated data." />
      {!open ? (
        <div className="ac-del">
          <i><Icon name="trash" size={26} /></i>
          <div><b>Delete account</b><span>This will permanently delete your account and every document, analysis and extraction you uploaded. This action cannot be undone.</span></div>
          <button className="ac-red" onClick={() => setOpen(true)}>Delete my account…</button>
        </div>
      ) : (
        <form className="ac-form" onSubmit={submit}>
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
    </section>
  );
}

export default function Account({ user, recoveryLeft, onChanged, onDeleted }) {
  const [sessions, setSessions] = useState(null);
  const [activity, setActivity] = useState(null);
  const [manage, setManage] = useState(0);
  const loadSessions = () => api("/auth/sessions").then(setSessions).catch(() => setSessions([]));
  const loadActivity = () => api("/auth/activity").then(setActivity).catch(() => setActivity([]));
  useEffect(() => { loadSessions(); loadActivity(); }, []);
  const jump = (id) => {
    if (id === "ac-dev") setManage((n) => n + 1);
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "center" });
  };
  return (
    <div className="ac">
      <div className="ac-r ac-r1"><Profile user={user} onChanged={onChanged} /><Security user={user} recoveryLeft={recoveryLeft} sessions={sessions} activity={activity} jump={jump}
        onPasswordChanged={() => { loadActivity(); loadSessions(); }} /></div>
      <div className="ac-r ac-r2"><Devices sessions={sessions} reload={loadSessions} forceOpen={manage} /><Activity activity={activity} /></div>
      <div className="ac-r ac-r3"><TwoFactor user={user} recoveryLeft={recoveryLeft} onChanged={() => { onChanged(); loadActivity(); }} /><Danger user={user} onDeleted={onDeleted} /></div>
    </div>
  );
}
