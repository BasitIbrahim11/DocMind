"use client";
import { useEffect, useMemo, useState } from "react";
import { Braces, Building2, Calendar, Check, Coins, Copy, Database, DollarSign, Download, FileText, Hash, Minus, Percent, Plus, RefreshCw, ShieldCheck, Sparkles, Table2 } from "lucide-react";
import { toast } from "sonner";
import { EvidenceButton } from "@/components/evidence/evidence-button";
import { DocSelect } from "@/components/shared/doc-select";
import { LengthControl } from "@/components/shared/length-control";
import { ExtractArt } from "@/components/illustrations/scenes";
import { Page, SectionCard } from "@/components/shared/page";
import { IconTile, SectionHead, StatCard } from "@/components/shared/section";
import { Reasoning, Thread, askDocs, useChat } from "@/components/shared/answer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { api, post } from "@/lib/api";
import { download, fmtSize, labelOf, toCsv } from "@/lib/format";
import { fromField } from "@/lib/evidence";
import type { ExtractResult, Template } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/providers/workspace-provider";

const iconFor = (k: string) => /date|due|issued/.test(k) ? Calendar : /currency/.test(k) ? Coins : /tax|vat|gst|percent|rate/.test(k) ? Percent
  : /amount|total|price|balance|cost|fee/.test(k) ? DollarSign : /vendor|supplier|company|merchant|seller|buyer|customer|address|organi|bank/.test(k) ? Building2
  : /number|_no$|^id$|_id$|code|ref/.test(k) ? Hash : FileText;
const MONEY = /amount|total|price|balance|cost|fee|tax|vat|gst|tip|subtotal/;
const money = (v: number, cur?: unknown) => {
  try { return v.toLocaleString("en-US", typeof cur === "string" && /^[A-Za-z]{3}$/.test(cur) ? { style: "currency", currency: cur.toUpperCase() } : { minimumFractionDigits: 2, maximumFractionDigits: 2 }); } catch { return String(v); }
};
const show = (v: unknown, k: string, cur?: unknown): string =>
  typeof v === "number" && MONEY.test(k) ? money(v, cur) : Array.isArray(v) ? `${v.length} item${v.length === 1 ? "" : "s"}` : typeof v === "object" && v ? JSON.stringify(v) : String(v);
const filled = (v: unknown) => v !== null && v !== undefined && v !== "" && !(Array.isArray(v) && !v.length);
const tone = (c: number) => (c >= 0.9 ? "text-success" : c >= 0.7 ? "text-warning" : "text-destructive");

/** One pretty-printed JSON line → coloured spans. */
function JsonLine({ text }: { text: string }) {
  const m = text.match(/^(\s*)("(?:[^"\\]|\\.)*")(:\s*)(.*)$/);
  const val = (v: string) => {
    const s = v.match(/^("(?:[^"\\]|\\.)*")(,?)$/);
    if (s) return <><span className="json-str">{s[1]}</span>{s[2]}</>;
    const n = v.match(/^(-?[\d.eE+-]+|true|false|null)(,?)$/);
    return n ? <><span className="json-num">{n[1]}</span>{n[2]}</> : <>{v}</>;
  };
  if (m) return <>{m[1]}<span className="json-key">{m[2]}</span>{m[3]}{val(m[4])}</>;
  const lone = text.match(/^(\s*)(.*)$/)!;
  return <>{lone[1]}{val(lone[2])}</>;
}

/** "Ask about this document": a full-width card — starters or the conversation above, the question bar below, answer length at the top right. */
function DocAsk({ docId, docName }: { docId: string; docName?: string }) {
  const { prefs, setPrefs } = useWorkspace();
  const [q, setQ] = useState("");
  const chat = useChat(askDocs(docId ? [docId] : [], prefs.answer_length));
  useEffect(() => { chat.setMsgs([]); setQ(""); }, [docId]); // eslint-disable-line react-hooks/exhaustive-deps
  const on = !!docId;
  const send = (t: string) => { setQ(""); void chat.send(t); };
  const starters = ["What is the total amount?", "Who is the vendor or sender?", "When is payment due?", "Summarize the key points"];
  return (
    <Card className="w-full"><CardContent className="space-y-4">
      <SectionHead icon={Sparkles} title="Ask about this document" description={on ? `Ask anything about ${docName}` : "Select a document to ask questions about it"} action={<LengthControl label="Answer length" value={prefs.answer_length} onChange={(v) => void setPrefs({ answer_length: v })} />} />
      {chat.msgs.length === 0 ? (
        <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">{starters.map((t) => <button key={t} disabled={!on} onClick={() => send(t)} className="rounded-xl border px-4 py-3 text-left text-sm font-medium transition-colors hover:border-primary/50 hover:bg-primary-soft disabled:opacity-50">{t}</button>)}</div>
      ) : <div className="max-h-[520px] w-full overflow-y-auto pr-1"><Thread msgs={chat.msgs} busy={chat.busy} onFollow={send} /></div>}
      <form className="flex w-full flex-col gap-2 sm:flex-row" onSubmit={(e) => { e.preventDefault(); if (q.trim()) send(q); }}>
        <Input className="h-11 flex-1" value={q} disabled={!on} onChange={(e) => setQ(e.target.value)} placeholder={on ? "Ask a question about this document…" : "Select a document first"} aria-label="Ask a question about this document" />
        <Button className="h-11 px-8" disabled={chat.busy || !on || !q.trim()}>Ask</Button>
      </form>
    </CardContent></Card>
  );
}

export function Extract() {
  const { ready, prefs, sel } = useWorkspace();
  const [target, setTarget] = useState(() => (sel.length === 1 ? sel[0] : ""));
  const [templates, setTemplates] = useState<Template[]>([]);
  const [mode, setMode] = useState("invoice"); // template key | auto | custom
  const [custom, setCustom] = useState("");
  const [res, setRes] = useState<ExtractResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [all, setAll] = useState(false);
  const [copied, setCopied] = useState(false);
  const [openRows, setOpenRows] = useState<Record<string, boolean>>({});
  const doc = ready.find((d) => d.id === target);
  const customOk = mode !== "custom" || custom.trim().length > 0;

  useEffect(() => { api<Template[]>("/extract/templates").then(setTemplates).catch(() => {}); }, []);
  const run = async (m = mode) => {
    if (!doc || (m === "custom" && !custom.trim())) return;
    setBusy(true); setRes(null); setAll(false);
    const schema_ = m === "custom" ? Object.fromEntries(custom.split(",").map((f) => [f.trim(), "string"]).filter(([k]) => k)) : null;
    try { setRes(await post<ExtractResult>("/extract", { doc_id: target, schema_, mode: m === "custom" ? "auto" : m })); }
    catch (e) { setRes({ error: e instanceof Error ? e.message : "Extraction failed" } as ExtractResult); }
    setBusy(false);
  };
  useEffect(() => { setRes(null); setAll(false); if (doc && mode !== "custom") void run(); }, [target, !!doc]); // eslint-disable-line react-hooks/exhaustive-deps
  const pickMode = (m: string) => { setMode(m); if (doc && m !== "custom") void run(m); };

  const data = res?.data ?? null;
  const rows = useMemo(() => (data ? Object.entries(data).filter(([, v]) => filled(v)) : []), [data]);
  const conf = rows.map(([k]) => res?.field_confidence?.[k]).filter((c): c is number => typeof c === "number");
  const avg = conf.length ? Math.round((conf.reduce((a, b) => a + b, 0) / conf.length) * 100) : null;
  const json = data ? JSON.stringify(data, null, 2) : "";
  const lines = json ? json.split("\n") : [];
  const ext = doc ? (doc.name.split(".").pop() || "").toUpperCase() : "";
  const schemaLabel = !data ? null : mode === "custom" ? "Custom" : res?.document_type && prefs.auto_detect ? labelOf(String(res.document_type)) : mode === "auto" ? "Auto-detected" : templates.find((t) => t.key === mode)?.label || "Invoice";
  const shown = all ? rows : rows.slice(0, 9);
  const base = doc?.name.replace(/\.[^.]+$/, "") || "extraction";

  const copy = async () => { try { await navigator.clipboard.writeText(json); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { toast.error("Copy failed"); } };
  const exportCsv = () => {
    if (!data) return;
    const table = Object.entries(data).find(([, v]) => Array.isArray(v) && v.length && typeof v[0] === "object");
    const flat = table ? (table[1] as Record<string, unknown>[]) : [Object.fromEntries(rows.map(([k, v]) => [k, v]))];
    download(`${base}.csv`, toCsv(flat), "text/csv");
  };

  return (
    <Page icon={Braces} tint="green" hue="teal" eyebrow="Extract" width="max-w-[1800px]" art={<ExtractArt className="w-full" />} title="Documents in. Structured data out."
      description="Turn invoices, receipts, contracts, résumés and scanned forms into validated JSON — with arithmetic checks, per-field confidence, one-click export and an Evidence button to where each value is printed.">
      <SectionCard icon={Sparkles} title="What to extract" description="Choose a document and a schema.">
        <div className="flex max-w-3xl flex-col gap-3">
          <DocSelect docs={ready} value={doc ? target : ""} onChange={setTarget} />
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="What to extract">
            {[...templates.map((t): [string, string] => [t.key, t.label]), ["auto", "Auto-detect"], ["custom", "Custom fields"]].map(([k, l]) => (
              <button key={k} onClick={() => pickMode(k)} className={cn("rounded-full border px-3.5 py-1.5 text-[13px] font-semibold transition-colors", mode === k ? "border-primary bg-primary text-primary-foreground" : "bg-card text-muted-foreground hover:border-primary/50")}>{l}</button>
            ))}
          </div>
          {mode === "custom" && (
            <div className="flex gap-2"><Input placeholder="patient_name, policy_number, … (comma separated)" value={custom} onChange={(e) => setCustom(e.target.value)} onKeyDown={(e) => e.key === "Enter" && run()} /><Button disabled={!doc || !customOk || busy} onClick={() => run()}>Extract</Button></div>
          )}
        </div>
      </SectionCard>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={Database} tint="primary" label="Fields extracted" value={data ? rows.length : "–"} hint="From this document" />
        <StatCard icon={ShieldCheck} tint="green" label="Confidence" value={avg !== null ? avg + "%" : "–"} hint={data && avg === null ? "Needs the AI model for scores" : "Average field confidence"} />
        <StatCard icon={Braces} tint="blue" label="Schema" value={<span className="text-xl">{schemaLabel || "–"}</span>} hint={schemaLabel ? `${rows.length} field${rows.length === 1 ? "" : "s"} mapped` : "Matched to the selected document"} />
        <StatCard icon={FileText} tint="orange" label="Document" value={<span className="text-xl">{doc ? ext || "File" : "–"}</span>} hint={doc ? [doc.num_pages ? `${doc.num_pages} page${doc.num_pages === 1 ? "" : "s"}` : "", fmtSize(doc.size)].filter(Boolean).join(" · ") : "Type of the selected document"} />
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-5">
          <Card><CardContent className="space-y-3">
            <SectionHead icon={Braces} title={<>Extracted JSON <em className="text-xs font-normal not-italic text-muted-foreground">(preview)</em></>} action={
              <div className="flex gap-1.5">
                <Button variant="secondary" size="sm" disabled={!json} onClick={copy}>{copied ? <Check /> : <Copy />}{copied ? "Copied" : "Copy"}</Button>
                <Button variant="secondary" size="sm" disabled={!json} onClick={() => download(`${base}.json`, json, "application/json")}><Download />JSON</Button>
                <Button variant="secondary" size="sm" disabled={!json} onClick={exportCsv}><Table2 />CSV</Button>
              </div>} />
            <div className="min-h-[220px] overflow-auto rounded-xl bg-[hsl(232_38%_9%)] p-4 font-mono text-[12.5px] leading-6 text-slate-300 dark:bg-black/40">
              {json ? <pre>{lines.map((l, i) => <div key={i} className="flex"><span className="mr-4 w-6 shrink-0 select-none text-right text-slate-600">{i + 1}</span><span className="whitespace-pre"><JsonLine text={l} /></span></div>)}</pre>
                : <div className="flex h-[190px] flex-col items-center justify-center gap-2 text-slate-500">{busy ? <><span className="h-5 w-5 animate-spin rounded-full border-2 border-slate-600 border-t-slate-300" />Extracting…</> : <><Braces className="h-6 w-6" /><b className="text-sm font-semibold">{doc ? "No data extracted" : "Select a document to preview its extracted JSON"}</b></>}</div>}
            </div>
          </CardContent></Card>
        </div>

        <Card><CardContent className="space-y-4">
          <SectionHead icon={Database} tint="green" title="Extracted fields" description="Key information identified in your document" action={doc && <Button variant="ghost" size="icon" disabled={busy} onClick={() => run()} aria-label="Re-run extraction"><RefreshCw className={cn(busy && "animate-spin")} /></Button>} />
          {res?.error && <p className="text-sm font-medium text-destructive">{res.error}</p>}
          {data ? (
            <>
              {(!!res?.errors?.length || res?.notes) && <div role="alert" className="rounded-lg bg-warning-soft px-3.5 py-2.5 text-[13px] font-medium text-warning">{res?.errors?.length ? res.errors.join(" · ") : res?.notes}</div>}
              {!!res?.warnings?.length && <div className="rounded-lg bg-muted px-3.5 py-2.5 text-[13px] text-muted-foreground"><b className="text-foreground">Model notes:</b> {res.warnings.join(" · ")}</div>}
              {res?.valid && res.method === "llm" && <Badge variant="success"><Check className="h-3 w-3" />All validation checks passed</Badge>}
              {rows.length === 0 ? <p className="text-sm text-muted-foreground">No fields could be extracted from this document.</p> : (
                <ul className="divide-y">{shown.map(([k, v]) => {
                  const c = res?.field_confidence?.[k], Icon = iconFor(k), text = show(v, k, data.currency), ev = res?.evidence?.[k];
                  const table = Array.isArray(v) && v.length > 0 && v.every((r) => r && typeof r === "object" && !Array.isArray(r)) ? (v as Record<string, unknown>[]) : null;
                  return (
                    <li key={k} className="py-2.5 text-sm">
                      <div className="flex items-center gap-3">
                        <IconTile icon={Icon} className="h-8 w-8 rounded-lg [&_svg]:h-4 [&_svg]:w-4" />
                        <span className="w-32 shrink-0 truncate text-muted-foreground">{labelOf(k)}</span>
                        {table ? <button onClick={() => setOpenRows((o) => ({ ...o, [k]: !o[k] }))} aria-expanded={!!openRows[k]} className="min-w-0 flex-1 truncate text-left font-bold text-primary hover:underline">{text} · {openRows[k] ? "hide" : "show"}</button>
                          : <b className="min-w-0 flex-1 truncate" title={text}>{text}</b>}
                        {typeof c === "number" && <em className={cn("text-xs font-bold not-italic tabular-nums", tone(c))}>{Math.round(c * 100)}%</em>}
                        {ev && doc && <EvidenceButton items={[fromField(doc, ev, text)]} />}
                      </div>
                      {table && openRows[k] && (
                        <div className="mt-2 overflow-x-auto rounded-lg border"><table className="w-full text-[13px]">
                          <thead className="bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground"><tr>{Object.keys(table[0]).map((h) => <th key={h} className="p-2">{labelOf(h)}</th>)}<th className="w-px p-2" /></tr></thead>
                          <tbody className="divide-y">{table.map((row, i) => { const re = res?.evidence?.[`${k}.${i}`]; return (
                            <tr key={i}>{Object.keys(table[0]).map((h) => <td key={h} className="p-2">{String(row[h] ?? "")}</td>)}<td className="p-2">{re && doc && <EvidenceButton items={[fromField(doc, re, Object.values(row).join(" "))]} />}</td></tr>); })}</tbody>
                        </table></div>
                      )}
                    </li>
                  );
                })}</ul>
              )}
              {rows.length > 9 && <Button variant="soft" className="w-full" onClick={() => setAll(!all)}>{all ? <Minus /> : <Plus />}{all ? "Show fewer fields" : `View all extracted fields (${rows.length})`}</Button>}
              <Reasoning steps={res?.reasoning} label="Model reasoning" />
            </>
          ) : <ul className="space-y-3" aria-hidden>{Array.from({ length: 8 }, (_, n) => <li key={n} className="flex items-center gap-3"><div className="skeleton h-8 w-8" /><div className="skeleton h-3 w-28" /><div className="skeleton ml-auto h-3 w-32" /></li>)}</ul>}
        </CardContent></Card>
      </div>

      <DocAsk docId={doc ? target : ""} docName={doc?.name} />
    </Page>
  );
}
