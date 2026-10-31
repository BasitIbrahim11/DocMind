"use client";
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Calendar, Clock, Eye, EyeOff, Laptop, Lock, Pencil, ShieldCheck, Smartphone, Trash2, User as UserIcon } from "lucide-react";
import { Page } from "@/components/shared/page";
import { SectionHead } from "@/components/shared/section";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, del, post } from "@/lib/api";
import { initials } from "@/lib/format";
import type { AuditEntry, SessionInfo, User } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useSession } from "@/providers/session-provider";

const EVENTS: Record<string, string> = {
  signup: "Account created", login: "Signed in", login_failed: "Failed sign-in attempt", mfa_failed: "Wrong two-factor code", password_changed: "Password changed",
  password_reset: "Password reset by email", "2fa_enabled": "Two-factor turned on", "2fa_disabled": "Two-factor turned off", reauth_failed: "Failed password confirmation", profile_updated: "Profile updated",
};
const when = (ts: number) => new Date(ts * 1000).toLocaleString("en-US");
const day = (ts: number) => new Date(ts * 1000).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
const device = (ua = ""): [string, string] => {
  const b = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const o = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Mac OS/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
  return [b, o ? `${b} on ${o}` : b];
};

type Msg = { ok?: boolean; text: string } | null;
const Notice = ({ m }: { m: Msg }) => m && <div role={m.ok ? "status" : "alert"} className={cn("rounded-lg border px-3.5 py-2.5 text-sm font-medium", m.ok ? "border-success/30 bg-success-soft text-success" : "border-destructive/30 bg-destructive-soft text-destructive")}>{m.text}</div>;
const msg = (e: unknown): Msg => ({ text: e instanceof Error ? e.message : "Something went wrong" });

/** One fact or shortcut of the account, in the same tile in the Profile and Security cards so both read as a pair. */
function InfoTile({ icon: Icon, tint, title, badge, sub, onClick, expanded }: { icon: typeof Lock; tint: string; title: string; badge?: React.ReactNode; sub?: React.ReactNode; onClick?: () => void; expanded?: boolean }) {
  const body = (
    <>
      <i className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-xl", tint)}><Icon className="h-5 w-5" /></i>
      <div className="min-w-0 space-y-1"><b className="block text-sm">{title}</b>{badge}{sub && <small className="block truncate text-xs text-muted-foreground">{sub}</small>}</div>
    </>
  );
  const box = "flex min-h-[88px] items-center gap-3.5 rounded-xl border bg-card p-4 text-left";
  return onClick
    ? <button onClick={onClick} aria-expanded={expanded} className={cn(box, "transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-card")}>{body}</button>
    : <div className={box}>{body}</div>;
}

function PwField({ id, label, value, onChange, auto, min }: { id: string; label: string; value: string; onChange: (v: string) => void; auto: string; min?: number }) {
  const [show, setShow] = useState(false);
  return (
    <div className="space-y-1.5"><Label htmlFor={id}>{label}</Label>
      <div className="relative"><Input id={id} type={show ? "text" : "password"} autoComplete={auto} required minLength={min} maxLength={128} value={value} onChange={(e) => onChange(e.target.value)} className="pr-11" />
        <button type="button" aria-label={show ? "Hide password" : "Show password"} onClick={() => setShow(!show)} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">{show ? <Eye className="h-[18px] w-[18px]" /> : <EyeOff className="h-[18px] w-[18px]" />}</button></div></div>
  );
}

function Profile({ user, onChanged }: { user: User; onChanged: () => Promise<void> }) {
  const [edit, setEdit] = useState(false);
  const [name, setName] = useState("");
  const [m, setM] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setM(null);
    try { await post("/auth/profile", { name }); await onChanged(); setEdit(false); } catch (ex) { setM(msg(ex)); }
    setBusy(false);
  };
  return (
    <Card className="h-full"><CardContent className="flex h-full flex-col gap-5">
      <SectionHead icon={UserIcon} title="Profile overview" description="Your account information and role details." action={!edit && <Button variant="secondary" size="sm" onClick={() => { setName(user.name || ""); setM(null); setEdit(true); }}><Pencil />Edit profile</Button>} />
      {edit ? (
        <form className="max-w-md space-y-3" onSubmit={save}>
          <Label htmlFor="pn">Full name</Label><Input id="pn" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
          <small className="block text-xs text-muted-foreground">You can sign in with your email or this name.</small><Notice m={m} />
          <div className="flex gap-2"><Button disabled={busy}>{busy ? "Saving…" : "Save changes"}</Button><Button type="button" variant="ghost" onClick={() => setEdit(false)}>Cancel</Button></div>
        </form>
      ) : (
        <>
          <div className="flex items-center gap-5">
            <span className="grid h-[72px] w-[72px] shrink-0 place-items-center rounded-full bg-gradient-to-br from-primary to-violet-400 text-2xl font-extrabold text-white shadow-glow">{initials(user)}</span>
            <div className="min-w-0"><h3 className="truncate text-xl font-extrabold">{user.name || user.email}</h3><p className="truncate text-sm text-muted-foreground">{user.email}</p></div>
          </div>
          <div className="mt-auto grid gap-3 sm:grid-cols-2">
            <InfoTile icon={Calendar} tint="bg-primary-soft text-primary" title="Member since" sub={day(user.created_at)} />
            <InfoTile icon={ShieldCheck} tint="bg-success-soft text-success" title="Account status" badge={<Badge variant="success">Active</Badge>} />
            <InfoTile icon={UserIcon} tint="bg-info-soft text-info" title="Role" badge={<Badge variant={user.role === "admin" ? "primary" : "default"}>{user.role === "admin" ? "Administrator" : "User"}</Badge>} />
            <InfoTile icon={Smartphone} tint="bg-orange-500/12 text-orange-500" title="Two-factor sign-in" badge={<Badge variant={user.totp_enabled ? "success" : "warning"}>{user.totp_enabled ? "On" : "Off"}</Badge>} />
          </div>
        </>
      )}
    </CardContent></Card>
  );
}

function ChangePassword({ onDone }: { onDone: () => void }) {
  const [f, setF] = useState({ cur: "", next: "", again: "" });
  const [m, setM] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (f.next !== f.again) return setM({ text: "The new passwords don't match." });
    setBusy(true); setM(null);
    try { await post("/auth/password/change", { current_password: f.cur, new_password: f.next }); setF({ cur: "", next: "", again: "" }); setM({ ok: true, text: "Password updated. Your other devices were signed out." }); onDone(); } catch (ex) { setM(msg(ex)); }
    setBusy(false);
  };
  return (
    <form onSubmit={submit} className="max-w-md space-y-3 rounded-xl border bg-muted/40 p-5" id="ac-pass">
      <b className="text-sm">Change password</b>
      <PwField id="cp" label="Current password" auto="current-password" value={f.cur} onChange={(v) => setF({ ...f, cur: v })} />
      <PwField id="np" label="New password" auto="new-password" min={8} value={f.next} onChange={(v) => setF({ ...f, next: v })} />
      <PwField id="np2" label="Confirm new password" auto="new-password" value={f.again} onChange={(v) => setF({ ...f, again: v })} />
      <Notice m={m} />
      <div className="flex items-center justify-between gap-3"><p className="flex items-center gap-2 text-xs text-muted-foreground"><ShieldCheck className="h-4 w-4" />8+ characters, an uppercase letter and a number.</p><Button disabled={busy}>{busy ? "Saving…" : "Change password"}</Button></div>
    </form>
  );
}

function Security({ user, recoveryLeft, sessions, activity, jump, onPasswordChanged }: { user: User; recoveryLeft: number; sessions: SessionInfo[] | null; activity: AuditEntry[] | null; jump: (id: string) => void; onPasswordChanged: () => void }) {
  const [pw, setPw] = useState(false);
  const changed = activity?.find((a) => a.event === "password_changed" || a.event === "password_reset");
  const n = sessions?.length ?? 0;
  const tiles: [typeof Lock, string, string, React.ReactNode, string, string][] = [
    [Lock, "bg-success-soft text-success", "Password", <Badge key="p" variant="success">Password set</Badge>, changed ? `Last changed ${day(changed.ts)}` : "Never changed", "ac-pass"],
    [ShieldCheck, "bg-orange-500/12 text-orange-500", "Two-factor authentication", <Badge key="t" variant={user.totp_enabled ? "success" : "warning"}>{user.totp_enabled ? "On" : "Off"}</Badge>, user.totp_enabled ? `${recoveryLeft} recovery code${recoveryLeft === 1 ? "" : "s"} left` : "Add an extra layer of security", "ac-2fa"],
    [Laptop, "bg-info-soft text-info", "Active devices", <Badge key="d" variant="info">{n} active device{n === 1 ? "" : "s"}</Badge>, "Manage your signed-in devices", "ac-dev"],
    [Clock, "bg-violet-500/12 text-violet-500", "Recent security events", <Badge key="e" variant="info">{activity?.length ?? 0} recent</Badge>, "View your account activity", "ac-act"],
  ];
  return (
    <Card className="h-full"><CardContent className="flex h-full flex-col gap-5">
      <SectionHead icon={ShieldCheck} tint="green" title="Account security" description="Overview of your security settings and account activity." />
      <div className="grid flex-1 auto-rows-fr gap-3 sm:grid-cols-2">{tiles.map(([Icon, tint, t, badge, sub, id]) => (
        <InfoTile key={t} icon={Icon} tint={tint} title={t} badge={badge} sub={sub} onClick={() => (id === "ac-pass" ? setPw(!pw) : jump(id))} expanded={id === "ac-pass" ? pw : undefined} />))}</div>
      {pw && <ChangePassword onDone={onPasswordChanged} />}
    </CardContent></Card>
  );
}

function Devices({ sessions, reload, openSignal }: { sessions: SessionInfo[] | null; reload: () => void; openSignal: number }) {
  const [manage, setManage] = useState(false);
  const [m, setM] = useState<Msg>(null);
  useEffect(() => { if (openSignal) setManage(true); }, [openSignal]);
  const others = async () => { try { await del("/auth/sessions"); setM({ ok: true, text: "Signed out of all other devices." }); reload(); } catch (ex) { setM(msg(ex)); } };
  return (
    <Card id="ac-dev" className="h-full"><CardContent className="flex h-full flex-col gap-4">
      <SectionHead icon={Laptop} tint="blue" title="Signed-in devices" description="These are the devices currently signed in to your account." action={<Button variant="secondary" size="sm" onClick={() => setManage(!manage)}>Manage devices</Button>} />
      {manage && <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted/50 px-4 py-3 text-sm"><span>{sessions && sessions.length > 1 ? "Sign out everywhere except this device." : "This is your only signed-in device."}</span><Button variant="outlineDestructive" size="sm" disabled={!(sessions && sessions.length > 1)} onClick={others}>Sign out other devices</Button></div>}
      <Notice m={m} />
      {!sessions ? <p className="text-sm text-muted-foreground">Loading…</p> : (
        <ul className="divide-y">{sessions.map((s) => {
          const [, label] = device(s.ua);
          return <li key={s.id} className="flex items-center gap-3 py-3"><i className="grid h-10 w-10 place-items-center rounded-lg bg-info-soft text-info"><Laptop className="h-5 w-5" /></i><div className="min-w-0 flex-1"><b className="block text-sm">{label}</b><small className="text-xs text-muted-foreground">{s.ip} · last active {when(s.last_seen)}</small></div>{s.current && <Badge variant="success">This device</Badge>}</li>;
        })}</ul>
      )}
    </CardContent></Card>
  );
}

function Activity({ activity }: { activity: AuditEntry[] | null }) {
  const [all, setAll] = useState(false);
  const list = activity ? (all ? activity : activity.slice(0, 4)) : null;
  return (
    <Card id="ac-act" className="h-full"><CardContent className="flex h-full flex-col gap-4">
      <SectionHead icon={Clock} tint="purple" title="Recent security activity" description="The latest activity on your account." action={(activity?.length ?? 0) > 4 && <Button variant="secondary" size="sm" onClick={() => setAll(!all)}>{all ? "Show less" : "View all"}</Button>} />
      {!list ? <p className="text-sm text-muted-foreground">Loading…</p> : list.length === 0 ? <p className="text-sm text-muted-foreground">Nothing yet.</p> : (
        <ul className="space-y-3 border-l-2 pl-4">{list.map((a, i) => <li key={i} className="relative flex items-start justify-between gap-3"><i className="absolute -left-[22px] top-1.5 h-2.5 w-2.5 rounded-full bg-primary ring-4 ring-card" /><div><b className="block text-sm">{EVENTS[a.event] || a.event}</b><small className="text-xs text-muted-foreground">{a.ip}</small></div><time className="shrink-0 text-xs text-muted-foreground">{when(a.ts)}</time></li>)}</ul>
      )}
    </CardContent></Card>
  );
}

function TwoFactor({ user, recoveryLeft, onChanged }: { user: User; recoveryLeft: number; onChanged: () => void }) {
  const [step, setStep] = useState<"idle" | "password" | "scan" | "codes" | "disable">("idle");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [setup, setSetup] = useState<{ qr: string; secret: string } | null>(null);
  const [codes, setCodes] = useState<string[]>([]);
  const [m, setM] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const reset = () => { setStep("idle"); setPassword(""); setCode(""); setSetup(null); setM(null); };
  const run = (fn: () => Promise<void>) => async (e: React.FormEvent) => { e.preventDefault(); setBusy(true); setM(null); try { await fn(); } catch (ex) { setM(msg(ex)); } setBusy(false); };
  const begin = run(async () => { setSetup(await post("/auth/2fa/setup", { password })); setPassword(""); setStep("scan"); });
  const enable = run(async () => { const d = await post<{ recovery_codes: string[] }>("/auth/2fa/enable", { code }); setCodes(d.recovery_codes); setSetup(null); setCode(""); setStep("codes"); onChanged(); });
  const disable = run(async () => { await post("/auth/2fa/disable", { password, code }); reset(); onChanged(); setM({ ok: true, text: "Two-factor authentication is off." }); });
  const save = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([`DocMind recovery codes for ${user.email}\nEach code works once.\n\n${codes.join("\n")}\n`], { type: "text/plain" }));
    a.download = "docmind-recovery-codes.txt"; a.click(); URL.revokeObjectURL(a.href);
  };
  return (
    <Card id="ac-2fa" className="h-full"><CardContent className="flex h-full flex-col gap-4">
      <SectionHead icon={ShieldCheck} tint="orange" title="Two-factor authentication" description="Require a code from an authenticator app in addition to your password." action={<Badge variant={user.totp_enabled ? "success" : "warning"}>{user.totp_enabled ? "On" : "Off"}</Badge>} />
      {step === "idle" && (
        <div className="flex flex-wrap items-center gap-4 rounded-xl bg-muted/50 p-4">
          <i className="grid h-12 w-12 place-items-center rounded-xl bg-orange-500/12 text-orange-500">{user.totp_enabled ? <ShieldCheck className="h-6 w-6" /> : <Smartphone className="h-6 w-6" />}</i>
          <div className="min-w-[220px] flex-1 text-sm"><b className="block">{user.totp_enabled ? "Two-factor is on" : "Add an extra layer of security"}</b>
            <span className="text-muted-foreground">{user.totp_enabled ? <>Sign-in needs your password and a 6-digit code. You have <b>{recoveryLeft}</b> unused recovery code{recoveryLeft === 1 ? "" : "s"}.{recoveryLeft <= 2 && " Turn two-factor off and on again for a fresh set."}</> : "Use an authenticator app (Google Authenticator, Authy, 1Password…) to protect your account."}</span></div>
          {user.totp_enabled ? <Button variant="secondary" onClick={() => setStep("disable")}>Turn off</Button> : <Button onClick={() => setStep("password")}>Set up two-factor</Button>}
        </div>
      )}
      {step === "idle" && <Notice m={m} />}
      {step === "password" && <form className="max-w-sm space-y-3" onSubmit={begin}><p className="text-sm text-muted-foreground">Confirm your password to continue.</p><Label htmlFor="tp">Password</Label><Input id="tp" type="password" autoComplete="current-password" required autoFocus value={password} onChange={(e) => setPassword(e.target.value)} /><Notice m={m} /><div className="flex gap-2"><Button disabled={busy}>Continue</Button><Button type="button" variant="ghost" onClick={reset}>Cancel</Button></div></form>}
      {step === "scan" && setup && (
        <form className="max-w-sm space-y-3" onSubmit={enable}>
          <p className="text-sm text-muted-foreground">Scan this QR code with your authenticator app, then enter the 6-digit code it shows.</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={setup.qr} alt="Two-factor QR code" className="h-44 w-44 rounded-lg border bg-white p-2" />
          <small className="block text-xs text-muted-foreground">Can&apos;t scan? Enter this key manually:</small><code className="block rounded-md bg-muted px-3 py-2 font-mono text-sm tracking-wider">{setup.secret.match(/.{1,4}/g)?.join(" ")}</code>
          <Label htmlFor="tc">6-digit code</Label><Input id="tc" className="font-mono tracking-widest" inputMode="numeric" autoComplete="one-time-code" required maxLength={7} value={code} onChange={(e) => setCode(e.target.value)} /><Notice m={m} />
          <div className="flex gap-2"><Button disabled={busy}>Turn on</Button><Button type="button" variant="ghost" onClick={reset}>Cancel</Button></div>
        </form>
      )}
      {step === "codes" && (
        <div className="space-y-3"><Notice m={{ ok: true, text: "Two-factor is on. Save these recovery codes now — they are shown only once and each works one time if you lose your phone." }} />
          <div className="grid max-w-md grid-cols-2 gap-2">{codes.map((c) => <code key={c} className="rounded-md bg-muted px-3 py-1.5 text-center font-mono text-sm">{c}</code>)}</div>
          <div className="flex gap-2"><Button variant="secondary" onClick={() => navigator.clipboard?.writeText(codes.join("\n"))}>Copy</Button><Button variant="secondary" onClick={save}>Download</Button><Button onClick={() => { setCodes([]); reset(); }}>I&apos;ve saved them</Button></div></div>
      )}
      {step === "disable" && <form className="max-w-sm space-y-3" onSubmit={disable}><p className="text-sm text-muted-foreground">Enter your password and a current code (or a recovery code).</p><Label htmlFor="dp">Password</Label><Input id="dp" type="password" autoComplete="current-password" required autoFocus value={password} onChange={(e) => setPassword(e.target.value)} /><Label htmlFor="dc">Code</Label><Input id="dc" className="font-mono" autoComplete="one-time-code" required maxLength={32} value={code} onChange={(e) => setCode(e.target.value)} /><Notice m={m} /><div className="flex gap-2"><Button disabled={busy}>Turn off</Button><Button type="button" variant="ghost" onClick={reset}>Cancel</Button></div></form>}
    </CardContent></Card>
  );
}

function Danger({ user, onDeleted }: { user: User; onDeleted: () => void }) {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [m, setM] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setM(null);
    try { await post("/auth/account/delete", { password, code: user.totp_enabled ? code : null }); onDeleted(); } catch (ex) { setM(msg(ex)); setBusy(false); }
  };
  return (
    <Card className="h-full border-destructive/30"><CardContent className="flex h-full flex-col gap-4">
      <SectionHead icon={AlertTriangle} tint="red" title="Danger zone" description="Permanently delete your account and all associated data." />
      {!open ? (
        <div className="flex flex-wrap items-center gap-4 rounded-xl bg-destructive-soft p-4"><i className="grid h-12 w-12 place-items-center rounded-xl bg-destructive/15 text-destructive"><Trash2 className="h-6 w-6" /></i>
          <div className="min-w-[220px] flex-1 text-sm"><b className="block">Delete account</b><span className="text-muted-foreground">Permanently deletes your account and every document, analysis and extraction you uploaded. This cannot be undone.</span></div>
          <Button variant="outlineDestructive" onClick={() => setOpen(true)}>Delete my account…</Button></div>
      ) : (
        <form className="max-w-sm space-y-3" onSubmit={submit}>
          <Label htmlFor="xp">Confirm your password</Label><Input id="xp" type="password" autoComplete="current-password" required autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
          {user.totp_enabled && <><Label htmlFor="xc">Two-factor code</Label><Input id="xc" className="font-mono" autoComplete="one-time-code" required maxLength={32} value={code} onChange={(e) => setCode(e.target.value)} /></>}
          <Notice m={m} /><div className="flex gap-2"><Button variant="destructive" disabled={busy}>{busy ? "Deleting…" : "Delete everything"}</Button><Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button></div>
        </form>
      )}
    </CardContent></Card>
  );
}

export function Account() {
  const { user, recoveryLeft, reload, endSession } = useSession();
  const [sessions, setSessions] = useState<SessionInfo[] | null>(null);
  const [activity, setActivity] = useState<AuditEntry[] | null>(null);
  const [manage, setManage] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const loadSessions = () => api<SessionInfo[]>("/auth/sessions").then(setSessions).catch(() => setSessions([]));
  const loadActivity = () => api<AuditEntry[]>("/auth/activity").then(setActivity).catch(() => setActivity([]));
  useEffect(() => { void loadSessions(); void loadActivity(); }, []);
  const jump = (id: string) => { if (id === "ac-dev") setManage((n) => n + 1); document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "center" }); };
  return (
    <Page icon={UserIcon} title="Account" description="Your profile, password, two-factor authentication and signed-in devices." width="max-w-7xl">
      <div ref={root} className="space-y-5">
        <div className="grid items-stretch gap-5 xl:grid-cols-2">
          <Profile user={user!} onChanged={reload} />
          <Security user={user!} recoveryLeft={recoveryLeft} sessions={sessions} activity={activity} jump={jump} onPasswordChanged={() => { void loadActivity(); void loadSessions(); }} />
        </div>
        <div className="grid items-stretch gap-5 xl:grid-cols-2"><Devices sessions={sessions} reload={loadSessions} openSignal={manage} /><Activity activity={activity} /></div>
        <div className="grid items-stretch gap-5 xl:grid-cols-2"><TwoFactor user={user!} recoveryLeft={recoveryLeft} onChanged={() => { void reload(); void loadActivity(); }} /><Danger user={user!} onDeleted={endSession} /></div>
      </div>
    </Page>
  );
}
