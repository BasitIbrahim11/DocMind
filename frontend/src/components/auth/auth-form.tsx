"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowRight, Check, Eye, EyeOff, Lock, Mail, Send, ShieldCheck, User } from "lucide-react";
import { Brand } from "@/components/shared/brand";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, post } from "@/lib/api";
import type { Me } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useSession } from "@/providers/session-provider";

export type AuthMode = "signin" | "signup" | "forgot" | "reset";

// Mirrors backend auth.check_password; the server stays the authority.
export const PASSWORD_RULES: [string, (p: string) => boolean][] = [
  ["At least 8 characters", (p) => p.length >= 8],
  ["One number", (p) => /\d/.test(p)],
  ["One uppercase letter", (p) => /[A-Z]/.test(p)],
];

const COPY: Record<string, [string, React.ReactNode, string]> = {
  signin: ["Welcome back", <>Sign in to your<br /><em className="not-italic text-primary">DocMind</em> account</>, "Continue analysing, extracting and understanding your documents with AI."],
  signup: ["Get started", "Create your account", "Start analysing your documents with AI"],
  forgot: ["Account recovery", <>Forgot <em className="not-italic text-primary">your password?</em></>, "Enter your email address and we'll create a secure link to reset your password."],
  reset: ["Account recovery", "Choose a new password", "Pick something you don't use anywhere else."],
  mfa: ["Two-factor", "Verify it's you", "Enter the 6-digit code from your authenticator app."],
};

function Field({ id, label, icon: Icon, right, ...props }: React.InputHTMLAttributes<HTMLInputElement> & { id: string; label: string; icon: typeof Mail; right?: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <Icon className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-muted-foreground" />
        <Input id={id} name={id} className="h-12 pl-11 pr-11" {...props} />
        {right}
      </div>
    </div>
  );
}

function HeroImage({ src }: { src: string }) {
  // artwork is pre-sized static PNGs served from /public; next/image's optimizer adds nothing here
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="" className="h-full w-full object-contain" draggable={false} />;
}

const hero: Record<AuthMode, string> = { signin: "/signin-hero.png", signup: "/signup-hero.png", forgot: "/recovery-hero.png", reset: "/recovery-hero.png" };

export function AuthForm({ mode }: { mode: AuthMode }) {
  const router = useRouter();
  const params = useSearchParams();
  const { signedIn } = useSession();
  const [cfg, setCfg] = useState({ signup_open: true, reset_enabled: false });
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [remember, setRemember] = useState(false);
  const [code, setCode] = useState("");
  const [mfaToken, setMfaToken] = useState("");
  const [token, setToken] = useState("");
  const [err, setErr] = useState("");
  const [info, setInfo] = useState(params.get("created") ? "Account created. Sign in with your email or full name and your password." : params.get("reset_done") ? "Password updated. Sign in with your new password." : "");
  const [busy, setBusy] = useState(false);
  const step = mode === "signin" && mfaToken ? "mfa" : mode;

  useEffect(() => { api<typeof cfg>("/auth/config").then(setCfg).catch(() => {}); }, []);
  useEffect(() => { // the reset link's token is kept in sessionStorage so it never stays in the address bar or history
    if (mode === "reset") { const t = sessionStorage.getItem("docmind.reset") || ""; setToken(t); if (!t) router.replace("/forgot"); }
  }, [mode, router]);

  const strong = PASSWORD_RULES.every(([, ok]) => ok(password));
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(""); setInfo("");
    if (mode === "signup" && !name.trim()) return setErr("Enter your full name.");
    if ((mode === "signup" || mode === "reset") && !strong) return setErr("Your password doesn't meet all the requirements below.");
    setBusy(true);
    try {
      if (step === "signin") {
        const d = await post<Me & { mfa_required?: boolean; mfa_token?: string }>("/auth/login", { email, password, remember });
        if (d.mfa_required) { setMfaToken(d.mfa_token!); setPassword(""); } else { signedIn(d); router.replace("/dashboard"); }
      } else if (step === "mfa") {
        signedIn(await post<Me>("/auth/login/mfa", { mfa_token: mfaToken, code, remember })); router.replace("/dashboard");
      } else if (mode === "signup") {
        await post("/auth/signup", { name: name.trim(), email, password, login: false });
        router.push("/login?created=1");
      } else if (mode === "forgot") {
        await post("/auth/password/forgot", { email });
        setInfo(cfg.reset_enabled ? "If an account exists for that address, we've emailed a reset link. It expires in 30 minutes."
          : "If an account exists for that address, a reset link has been printed in the terminal where DocMind is running. It expires in 30 minutes.");
      } else {
        await post("/auth/password/reset", { token, password });
        sessionStorage.removeItem("docmind.reset");
        router.push("/login?reset_done=1");
      }
    } catch (ex) { setErr(ex instanceof Error ? ex.message : "Something went wrong."); }
    setBusy(false);
  };

  const [eyebrow, title, sub] = COPY[step];
  const eye = (
    <button type="button" onClick={() => setShowPw(!showPw)} aria-label={showPw ? "Hide password" : "Show password"} aria-pressed={showPw}
      className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground hover:text-foreground">{showPw ? <Eye className="h-[18px] w-[18px]" /> : <EyeOff className="h-[18px] w-[18px]" />}</button>
  );
  const label = { signin: "Sign in", mfa: "Verify", signup: "Create account", forgot: "Send reset link", reset: "Update password" }[step];
  return (
    <div className={cn("grid min-h-screen bg-background lg:grid-cols-[minmax(420px,1fr)_1.1fr]", mode === "signup" && "lg:grid-cols-[1.1fr_minmax(420px,1fr)]")}>
      {mode === "signup" && <aside className="relative hidden overflow-hidden bg-[#101740] lg:block" aria-hidden><HeroImage src={hero.signup} /></aside>}
      <main className="flex items-center justify-center p-6 sm:p-10">
        <form onSubmit={submit} className="w-full max-w-[440px] space-y-5" noValidate={false}>
          <Brand />
          <div className="space-y-2 pt-3">
            <p className="text-xs font-bold uppercase tracking-widest text-primary">{eyebrow}</p>
            <h1 className="text-[32px] font-extrabold leading-[1.1] tracking-tight">{title}</h1>
            <p className="text-[15px] text-muted-foreground">{sub}</p>
          </div>

          {info && <div role="status" className="rounded-lg border border-success/30 bg-success-soft px-3.5 py-2.5 text-sm font-medium text-success">{info}</div>}
          {err && <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive-soft px-3.5 py-2.5 text-sm font-medium text-destructive">{err}</div>}

          {mode === "signup" && <Field id="name" label="Full name" icon={User} type="text" autoComplete="name" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="Enter your full name" />}
          {(mode === "signup" || mode === "forgot") && <Field id="email" label="Email address" icon={Mail} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />}
          {step === "signin" && <Field id="login" label="Email or full name" icon={User} type="text" autoComplete="username" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com or your full name" />}
          {(step === "signin" || mode === "signup" || mode === "reset") && (
            <Field id="password" label={mode === "reset" ? "New password" : "Password"} icon={Lock} right={eye} type={showPw ? "text" : "password"} required maxLength={128}
              autoComplete={mode === "signin" ? "current-password" : "new-password"} value={password} onChange={(e) => setPassword(e.target.value)} placeholder={mode === "signin" ? "Enter your password" : "Create a strong password"} />
          )}
          {(mode === "signup" || mode === "reset") && (
            <ul className="space-y-1.5" aria-label="Password requirements">
              {PASSWORD_RULES.map(([t, ok]) => (
                <li key={t} className={cn("flex items-center gap-2 text-[13px] transition-colors", ok(password) ? "text-success" : "text-muted-foreground")}>
                  <i className={cn("grid h-4 w-4 place-items-center rounded-full border", ok(password) ? "border-success bg-success text-white" : "border-input")}>{ok(password) && <Check className="h-2.5 w-2.5" strokeWidth={4} />}</i>{t}
                </li>
              ))}
            </ul>
          )}
          {step === "mfa" && <Field id="code" label="Authentication code" icon={ShieldCheck} className="h-12 pl-11 font-mono tracking-widest" autoComplete="one-time-code" required autoFocus maxLength={32} value={code} onChange={(e) => setCode(e.target.value)} placeholder="123456 or a recovery code" />}

          {(step === "signin" || step === "mfa") && (
            <div className="flex items-center justify-between">
              <label className="flex cursor-pointer items-center gap-2 text-sm font-medium"><Checkbox checked={remember} onCheckedChange={(v) => setRemember(v === true)} />Keep me signed in</label>
              {step === "signin" && <Link href="/forgot" className="text-sm font-semibold text-primary hover:underline">Forgot password?</Link>}
            </div>
          )}

          <Button size="lg" className="h-12 w-full text-[15px]" disabled={busy}>
            {busy ? "Please wait…" : <>{mode === "forgot" && <Send />}{label}{step === "signin" && <ArrowRight />}</>}
          </Button>

          {mode === "forgot" && (
            <div className="flex gap-3 rounded-xl border bg-card p-4">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary"><ShieldCheck className="h-5 w-5" /></span>
              <div className="text-[13px]"><b className="block text-sm">Secure password reset</b><span className="text-muted-foreground">{cfg.reset_enabled ? "We'll email you a single-use link." : "Without a mail server, the link appears in the terminal running DocMind."} It expires in 30 minutes.</span></div>
            </div>
          )}

          <p className="text-center text-sm text-muted-foreground">
            {step === "signin" && cfg.signup_open && <>Don&apos;t have an account? <Link href="/signup" className="font-semibold text-primary hover:underline">Sign up</Link></>}
            {mode === "signup" && <>Already have an account? <Link href="/login" className="font-semibold text-primary hover:underline">Sign in</Link></>}
            {(mode === "forgot" || mode === "reset") && <Link href="/login" className="inline-flex items-center gap-1.5 font-semibold text-primary hover:underline"><ArrowLeft className="h-4 w-4" />Back to sign in</Link>}
            {step === "mfa" && <button type="button" onClick={() => { setMfaToken(""); setCode(""); }} className="inline-flex items-center gap-1.5 font-semibold text-primary hover:underline"><ArrowLeft className="h-4 w-4" />Back to sign in</button>}
          </p>
        </form>
      </main>
      {mode !== "signup" && <aside className="relative hidden overflow-hidden bg-[#101740] lg:block" aria-hidden><HeroImage src={hero[mode]} /></aside>}
    </div>
  );
}
