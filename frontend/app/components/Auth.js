"use client";
import { useEffect, useState } from "react";
import { api, post, setCsrf } from "./ui";

const TITLES = {
  signin: ["Welcome back", "Sign in to your DocMind workspace"],
  signup: ["Create your account", "Your documents stay private to your account"],
  mfa: ["Two-factor verification", "Enter the 6-digit code from your authenticator app"],
  forgot: ["Reset your password", "We'll email you a link to choose a new one"],
  reset: ["Choose a new password", "Pick something long that you don't use anywhere else"],
};

export default function Auth({ onAuthed, resetToken }) {
  const [mode, setMode] = useState(resetToken ? "reset" : "signin");
  const [cfg, setCfg] = useState({ signup_open: true, reset_enabled: false });
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [code, setCode] = useState("");
  const [mfaToken, setMfaToken] = useState("");
  const [err, setErr] = useState("");
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => { api("/auth/config").then(setCfg).catch(() => {}); }, []);
  const go = (m) => { setMode(m); setErr(""); setInfo(""); setPassword(""); setConfirm(""); setCode(""); };

  const finish = (d) => { setCsrf(d.csrf); onAuthed(d.user); };
  const submit = async (e) => {
    e.preventDefault();
    setErr(""); setInfo("");
    if ((mode === "signup" || mode === "reset") && password !== confirm) return setErr("The two passwords don't match.");
    if ((mode === "signup" || mode === "reset") && password.length < 10) return setErr("Use at least 10 characters.");
    setBusy(true);
    try {
      if (mode === "signin") {
        const d = await post("/auth/login", { email, password });
        if (d.mfa_required) { setMfaToken(d.mfa_token); setMode("mfa"); setPassword(""); } else finish(d);
      } else if (mode === "signup") {
        finish(await post("/auth/signup", { email, password }));
      } else if (mode === "mfa") {
        finish(await post("/auth/login/mfa", { mfa_token: mfaToken, code }));
      } else if (mode === "forgot") {
        await post("/auth/password/forgot", { email });
        setInfo("If an account exists for that address, a reset link is on its way. It expires in 30 minutes.");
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

  const [title, sub] = TITLES[mode];
  return (
    <div className="auth">
      <form className="auth-card" onSubmit={submit}>
        <div className="auth-brand"><div className="logo">D</div><b>DocMind</b></div>
        <h1>{title}</h1>
        <p className="muted">{sub}</p>

        {info && <div className="note ok">{info}</div>}
        {err && <div className="note bad" role="alert">{err}</div>}

        {(mode === "signin" || mode === "signup" || mode === "forgot") && (<>
          <label className="lbl" htmlFor="email">Email</label>
          <input id="email" className="input" type="email" autoComplete="username" required autoFocus
            value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" />
        </>)}

        {(mode === "signin" || mode === "signup" || mode === "reset") && (<>
          <label className="lbl" htmlFor="pw">{mode === "reset" ? "New password" : "Password"}</label>
          <input id="pw" className="input" type="password" required maxLength={128}
            autoComplete={mode === "signin" ? "current-password" : "new-password"}
            value={password} onChange={(e) => setPassword(e.target.value)} />
        </>)}
        {(mode === "signup" || mode === "reset") && (<>
          <label className="lbl" htmlFor="pw2">Confirm password</label>
          <input id="pw2" className="input" type="password" required maxLength={128} autoComplete="new-password"
            value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          <small className="hint-s">At least 10 characters. A passphrase of a few random words works well.</small>
        </>)}

        {mode === "mfa" && (<>
          <label className="lbl" htmlFor="code">Authentication code</label>
          <input id="code" className="input code" inputMode="text" autoComplete="one-time-code" required autoFocus
            maxLength={32} value={code} onChange={(e) => setCode(e.target.value)} placeholder="123456 or a recovery code" />
        </>)}

        <button className="btn primary wide" disabled={busy}>
          {busy ? "Please wait…" : { signin: "Sign in", signup: "Create account", mfa: "Verify", forgot: "Send reset link", reset: "Update password" }[mode]}
        </button>

        <div className="auth-links">
          {mode === "signin" && (<>
            {cfg.signup_open && <button type="button" className="lnk" onClick={() => go("signup")}>Create an account</button>}
            {cfg.reset_enabled && <button type="button" className="lnk" onClick={() => go("forgot")}>Forgot password?</button>}
          </>)}
          {(mode === "signup" || mode === "forgot" || mode === "mfa" || mode === "reset") &&
            <button type="button" className="lnk" onClick={() => go("signin")}>Back to sign in</button>}
        </div>
      </form>
    </div>
  );
}
