"use client";
import { useEffect, useRef, useState } from "react";
import { Send, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EvidenceButton } from "@/components/evidence/evidence-button";
import { LengthControl } from "./length-control";
import { fromRow, fromSource } from "@/lib/evidence";
import { post } from "@/lib/api";
import type { AskResult, EvidenceItem, Length, Msg, RowEvidence, Source } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/providers/workspace-provider";
import { RichText } from "./rich-text";

const BASIS = {
  stated: ["Stated in document", "success"], inferred: ["Inferred from document", "info"],
  general_knowledge: ["Outside knowledge", "warning"], not_in_document: ["Not in document", "destructive"],
} as const;

const srcLabel = (s: Source) => `${s.side ? s.side + " · " : ""}${s.doc_name} · p.${s.page}${s.kind !== "text" ? " · " + s.kind : ""}`;

export function Reasoning({ steps, label = "Show reasoning" }: { steps?: string[]; label?: string }) {
  if (!steps?.length) return null;
  return (
    <details className="group rounded-lg border bg-muted/50 px-3 py-2 text-[13px]">
      <summary className="cursor-pointer select-none font-semibold text-muted-foreground group-open:text-foreground">{label} ({steps.length} steps)</summary>
      <ol className="ml-5 mt-2 list-decimal space-y-1 text-muted-foreground">{steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
    </details>
  );
}

export const UserBubble = ({ text }: { text: string }) => (
  <div className="ml-auto max-w-[85%] rounded-2xl rounded-br-md bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground shadow-glow">{text}</div>
);
export const Thinking = ({ label = "Analysing the documents…" }: { label?: string }) => (
  <div className="flex w-fit items-center gap-3 rounded-2xl rounded-bl-md border bg-card px-4 py-3 text-sm text-muted-foreground shadow-card"><span className="dot-typing flex gap-1"><i /><i /><i /></span>{label}</div>
);

const LENGTH_NAME = { short: "Short answer", balanced: "Balanced answer", detailed: "Detailed answer" };

/** A page citation with its Evidence button (opens the full-screen viewer on that source, with the answer's other sources one click away). */
function Citation({ items, sources, i }: { items: EvidenceItem[]; sources: Source[]; i: number }) {
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border bg-background py-0.5 pl-3 pr-0.5 text-xs font-semibold text-muted-foreground">
      <span className="truncate" title={sources[i].snippet}>{srcLabel(sources[i])}</span><EvidenceButton items={items} start={i} side={sources[i].side} />
    </span>
  );
}

export function Answer({ m, onFollow }: { m: AskResult & { error?: boolean }; onFollow?: (q: string) => void }) {
  const { prefs } = useWorkspace();
  const cite = prefs.citation_style; // inline chips | numbered footnotes | hidden
  const [basis, tone] = (m.basis && BASIS[m.basis]) || ["", "default"];
  const sources = m.sources ?? [];
  const items = sources.map(fromSource);
  const names = Object.fromEntries(sources.map((s) => [s.doc_id, s.doc_name]));
  if (m.error) return <div className="max-w-[92%] rounded-2xl rounded-bl-md border border-destructive/30 bg-destructive-soft px-4 py-3 text-sm text-destructive">{m.answer}</div>;
  const cell = (text: string, ev?: RowEvidence | null) => (
    <div className="space-y-1.5"><span>{text}</span>{ev && <div><EvidenceButton items={[fromRow(ev, names[ev.doc_id] ?? "Document")]} side={ev.side} /></div>}</div>
  );
  return (
    <div className="w-full space-y-3 rounded-2xl rounded-bl-md border bg-card px-5 py-4 text-sm leading-relaxed shadow-card">
      <RichText text={m.answer} />
      {!!m.comparison?.length && (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-[13px]">
            <thead className="bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground"><tr><th className="p-2.5">Aspect</th><th className="p-2.5">Document A</th><th className="p-2.5">Document B</th><th className="p-2.5">Verdict</th></tr></thead>
            <tbody className="divide-y">{m.comparison.map((r, i) => <tr key={i} className="align-top"><td className="p-2.5 font-semibold">{r.aspect}</td><td className="p-2.5">{cell(r.a, r.a_evidence)}</td><td className="p-2.5">{cell(r.b, r.b_evidence)}</td><td className="p-2.5">{r.verdict}</td></tr>)}</tbody>
          </table>
        </div>
      )}
      <Reasoning steps={m.reasoning} />
      <div className="flex flex-wrap items-center gap-2">
        {basis && <Badge variant={tone as "success"}>{basis}</Badge>}
        {m.length && <Badge variant="outline">{LENGTH_NAME[m.length]}</Badge>}
        {m.confidence !== undefined && (
          <span className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground" title="Confidence">
            <span className="h-1.5 w-14 overflow-hidden rounded-full bg-secondary"><i className="block h-full rounded-full bg-primary" style={{ width: m.confidence * 100 + "%" }} /></span>{Math.round(m.confidence * 100)}%
          </span>
        )}
        {m.mode === "refusal" && <Badge variant="destructive">Insufficient evidence</Badge>}
      </div>
      {cite === "inline" && !!sources.length && (
        <div className="flex flex-wrap items-center gap-2" aria-label="Sources">{sources.map((_, j) => <Citation key={j} items={items} sources={sources} i={j} />)}</div>
      )}
      {cite === "footnote" && !!sources.length && (
        <ol className="ml-5 list-decimal space-y-1.5 text-xs text-muted-foreground">{sources.map((s, j) => <li key={j}><span className="mr-2" title={s.snippet}>{srcLabel(s)}</span><EvidenceButton items={items} start={j} side={s.side} /></li>)}</ol>
      )}
      {prefs.followups && !!m.follow_ups?.length && (
        <div className="flex flex-wrap gap-2 border-t pt-3">
          {m.follow_ups.map((f, i) => <button key={i} onClick={() => onFollow?.(f)} className="rounded-full bg-primary-soft px-3 py-1.5 text-left text-xs font-semibold text-primary transition-colors hover:bg-primary/15">{f}</button>)}
        </div>
      )}
    </div>
  );
}

export function Thread({ msgs, busy, onFollow, busyLabel }: { msgs: Msg[]; busy: boolean; onFollow?: (q: string) => void; busyLabel?: string }) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [msgs, busy]);
  return (
    <div className="flex flex-col gap-4" aria-live="polite">
      {msgs.map((m, i) => (m.role === "q" ? <UserBubble key={i} text={m.text} /> : <Answer key={i} m={m} onFollow={onFollow} />))}
      {busy && <Thinking label={busyLabel} />}
      <div ref={end} />
    </div>
  );
}

/** Conversation state + sending. `ask` performs the request for one question. */
export function useChat(ask: (question: string, history: { q: string; a: string }[]) => Promise<AskResult>, initial: Msg[] = []) {
  const [msgs, setMsgs] = useState<Msg[]>(initial);
  const [busy, setBusy] = useState(false);
  const send = async (question: string) => {
    const text = question.trim();
    if (!text || busy) return;
    const history = msgs.reduce<{ q: string; a: string }[]>((h, m, i) => {
      const prev = msgs[i - 1];
      return m.role === "a" && !m.error && prev?.role === "q" ? [...h, { q: prev.text, a: m.answer }] : h;
    }, []);
    setMsgs((m) => [...m, { role: "q", text }]);
    setBusy(true);
    try { const r = await ask(text, history); setMsgs((m) => [...m, { role: "a", ...r }]); return r; }
    catch (e) { setMsgs((m) => [...m, { role: "a", error: true, answer: "Error: " + (e instanceof Error ? e.message : "request failed") }]); }
    finally { setBusy(false); }
  };
  return { msgs, setMsgs, busy, send };
}

/** The question bar pinned to the bottom of Ask & Reason / Visual Intelligence: answer length, question, send. */
export function AskBar({ value, onChange, onSend, busy, placeholder, disabled }: { value: string; onChange: (v: string) => void; onSend: () => void; busy: boolean; placeholder: string; disabled?: boolean }) {
  const { prefs, setPrefs } = useWorkspace();
  return (
    <form className="flex flex-wrap items-center gap-3 border-t bg-card/90 px-4 py-3 backdrop-blur-md md:px-8" onSubmit={(e) => { e.preventDefault(); onSend(); }}>
      <LengthControl label="Answer length" value={prefs.answer_length} onChange={(v) => void setPrefs({ answer_length: v })}
        hints={{ short: "One or two sentences", balanced: "A concise paragraph with the key figures", detailed: "A thorough, structured answer with reasoning steps" }} />
      <div className="relative min-w-[240px] flex-1">
        <Sparkles className="pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-primary" />
        <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} maxLength={4000} disabled={disabled}
          className={cn("h-12 w-full rounded-xl border border-input bg-background pl-11 pr-4 text-sm shadow-sm transition-colors focus-visible:border-primary disabled:opacity-60")} />
      </div>
      <Button size="lg" disabled={busy || !value.trim() || disabled} className="h-12 px-6"><Send />{busy ? "Thinking…" : "Ask"}</Button>
    </form>
  );
}

export const askDocs = (doc_ids: string[], length?: Length) => (question: string, history: { q: string; a: string }[]) => post<AskResult>("/ask", { question, doc_ids, history, length });
