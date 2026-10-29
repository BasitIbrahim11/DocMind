"use client";
import { useEffect, useState } from "react";
import { api, Icon, post, setCsrf } from "./ui";
import { Brand, RecoveryHero, SigninHero, SignupHero } from "./AuthArt";

const COPY = {
  mfa: ["Two-factor", "Verify it's you", "Enter the 6-digit code from your authenticator app."],
  forgot: ["Account recovery", "", "Enter your email address and we'll create a secure link to reset your password."],
  reset: ["Account recovery", "Choose a new password", "Pick something you don't use anywhere else."],
};
const SUBMIT = { signin: "Sign in", signup: "Sign up", mfa: "Verify", forgot: "Send reset link", reset: "Update password" };

// Mirrors backend auth.check_password; the server stays the authority.
const RULES = [
  ["At least 8 characters", (p) => p.length >= 8],
  ["One number", (p) => /\d/.test(p)],
  ["One uppercase letter", (p) => /[A-Z]/.test(p)],
];

const FIELD_SALT = "dm";
const unlock = (e) => e.target.removeAttribute("readonly");

function Field({ id, label, icon, right, ...props }) {
  return (<>
    <label className="ax-lbl" htmlFor={id}>{label}</label>
    <div className="ax-field">
      <span className="ax-ic"><Icon name={icon} size={20} /></span>
      <input id={id} name={id + "-" + FIELD_SALT} readOnly onFocus={unlock} data-lpignore="true" data-1p-ignore {...props} />
      {right}
    </div>
  </>);
}

export default function Auth({ onAuthed, resetToken }) {
  const [mode, setMode] = useState(resetToken ? "reset" : "signin");
  const [cfg, setCfg] = useState({ signup_open: true, reset_enabled: false });
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [remember, setRemember] = useState(false);
  const [code, setCode] = useState("");
  const [mfaToken, setMfaToken] = useState("");
  const [err, setErr] = useState("");
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => { api("/auth/config").then(setCfg).catch(() => {}); }, []);
  const clear = () => { setErr(""); setInfo(""); setName(""); setEmail(""); setPassword(""); setShowPw(false); setCode(""); };
  const go = (m) => { // each screen is a history entry, so the browser's Back/Forward buttons move between them
    window.history.pushState({ dm: "auth", mode: m }, "");
    setMode(m); clear();
  };

  useEffect(() => {
    window.history.replaceState({ dm: "auth", mode: resetToken ? "reset" : "signin" }, "");
    const onPop = (e) => {
      const m = e.state?.dm === "auth" ? e.state.mode : "signin";
      setMode(m === "reset" && !resetToken ? "signin" : m); clear();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [resetToken]);

  const finish = (d) => { setCsrf(d.csrf); onAuthed(d.user); };
  const strong = RULES.every(([, ok]) => ok(password));
  const submit = async (e) => {
    e.preventDefault();
    setErr(""); setInfo("");
    if (mode === "signup" && !name.trim()) return setErr("Enter your full name.");
    if ((mode === "signup" || mode === "reset") && !strong) return setErr("Your password doesn't meet all the requirements below.");
    setBusy(true);
    try {
      if (mode === "signin") {
        const d = await post("/auth/login", { email, password, remember });
        if (d.mfa_required) { setMfaToken(d.mfa_token); setMode("mfa"); setPassword(""); } else finish(d);
      } else if (mode === "signup") {
        await post("/auth/signup", { name: name.trim(), email, password, login: false });
        go("signin");
        setInfo("Account created. Sign in with your email or full name and your password.");
      } else if (mode === "mfa") {
        finish(await post("/auth/login/mfa", { mfa_token: mfaToken, code, remember }));
      } else if (mode === "forgot") {
        await post("/auth/password/forgot", { email });
        setInfo("If an account exists for that address, a reset link has been printed in the terminal where DocMind is running. It expires in 30 minutes.");
      } else if (mode === "reset") {
        await post("/auth/password/reset", { token: resetToken, password });
        go("signin");
        setInfo("Password updated. Sign in with your new password.");
      }
    } catch (ex) {
      setErr(ex.message);
    }
    setBusy(false);
  };

  const eye = (
    <button type="button" className="ax-eye" onClick={() => setShowPw(!showPw)}
      aria-label={showPw ? "Hide password" : "Show password"} aria-pressed={showPw}>
      <Icon name={showPw ? "eye" : "eyeoff"} size={20} />
    </button>
  );
  const pwType = showPw ? "text" : "password";
  const signup = mode === "signup";
  const recovery = mode === "forgot" || mode === "reset";

  let head;
  if (mode === "signin") head = (<>
    <p className="ax-eyebrow">Welcome back</p>
    <h1>Sign in to your<br /><em>DocMind</em> account</h1>
    <p className="ax-sub">Continue analysing, extracting and understanding your documents with AI.</p>
  </>);
  else if (signup) head = (<>
    <h1 className="ax-center">Create your account</h1>
    <p className="ax-sub ax-center">Start analysing your documents with AI</p>
  </>);
  else if (mode === "forgot") head = (<>
    <p className="ax-eyebrow">{COPY.forgot[0]}</p>
    <h1>Forgot <em>your password?</em></h1>
    <p className="ax-sub">{COPY.forgot[2]}</p>
  </>);
  else head = (<>
    <p className="ax-eyebrow">{COPY[mode][0]}</p>
    <h1>{COPY[mode][1]}</h1>
    <p className="ax-sub">{COPY[mode][2]}</p>
  </>);

  const form = (
    <form className={"ax-form" + (signup ? " ax-card" : "")} onSubmit={submit}>
      {signup ? <div className="ax-brand-c"><Brand /></div> : <Brand />}
      {head}

      {info && <div className="note ok">{info}</div>}
      {err && <div className="note bad" role="alert">{err}</div>}

      {signup && <Field id="name" label="Full name" icon="user" type="text" autoComplete="off" required
        maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="Enter your full name" />}

      {(signup || mode === "forgot") && (
        <Field id="email" label="Email address" icon="mail" type="email" autoComplete="off" required
          value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
      )}
      {mode === "signin" && (
        <Field id="login" label="Email or full name" icon="user" type="text" autoComplete="off" required maxLength={254}
          value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com or your full name" />
      )}

      {(mode === "signin" || signup || mode === "reset") && (
        <Field id="pw" label={mode === "reset" ? "New password" : "Password"} icon="lock" right={eye} type={pwType} required maxLength={128}
          autoComplete="new-password"
          value={password} onChange={(e) => setPassword(e.target.value)}
          placeholder={mode === "signin" ? "Enter your password" : "Create a strong password"} />
      )}

      {(signup || mode === "reset") && (
        <ul className="ax-rules" aria-label="Password requirements">
          {RULES.map(([t, ok]) => <li key={t} className={ok(password) ? "met" : ""}><i><Icon name="check" size={10} /></i>{t}</li>)}
        </ul>
      )}

      {mode === "mfa" && (<>
        <label className="ax-lbl" htmlFor="code">Authentication code</label>
        <div className="ax-field">
          <span className="ax-ic"><Icon name="shield" size={20} /></span>
          <input id="code" className="code" inputMode="text" autoComplete="one-time-code" required autoFocus maxLength={32}
            value={code} onChange={(e) => setCode(e.target.value)} placeholder="123456 or a recovery code" />
        </div>
      </>)}

      {mode === "signin" && (
        <div className="ax-row">
          <label className="ax-check"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Keep me signed in</label>
          <button type="button" className="ax-lnk" onClick={() => go("forgot")}>Forgot password?</button>
        </div>
      )}

      <button className="ax-btn" disabled={busy}>
        {busy ? "Please wait…" : <>{mode === "forgot" && <Icon name="send" size={18} />}{SUBMIT[mode]}{mode === "signin" && <Icon name="arrow" size={18} />}</>}
      </button>

      {mode === "forgot" && (<>
        <div className="ax-or"><span>or</span></div>
        <div className="ax-info">
          <i><Icon name="shield" size={22} /></i>
          <div><b>Secure password reset</b>
            <span>We'll show a reset link in the terminal running DocMind.<br />The link will expire in 30 minutes for security.</span></div>
        </div>
      </>)}

      <p className="ax-switch">
        {mode === "signin" && cfg.signup_open && <>Don't have an account? <button type="button" className="ax-lnk" onClick={() => go("signup")}>Sign up</button></>}
        {signup && <>Already have an account? <button type="button" className="ax-lnk" onClick={() => go("signin")}>Sign in</button></>}
        {(mode === "forgot" || mode === "mfa" || mode === "reset") &&
          <button type="button" className="ax-lnk ax-back" onClick={() => go("signin")}><Icon name="back" size={18} />Back to sign in</button>}
      </p>
    </form>
  );

  return signup ? (
    <div className="ax ax-up"><SignupHero /><main className="ax-panel">{form}</main></div>
  ) : (
    <div className={"ax ax-in" + (recovery ? " ax-rec" : "")}><main className="ax-panel">{form}</main>{recovery ? <RecoveryHero /> : <SigninHero />}</div>
  );
}
