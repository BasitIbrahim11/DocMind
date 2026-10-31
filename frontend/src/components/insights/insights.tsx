"use client";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowRight, BarChart3, Download, FileText, Image as ImageIcon, Lightbulb, ListChecks, MessageSquareText, RefreshCw, Rocket, ShieldAlert, Sparkles, Table2, Target, Type } from "lucide-react";
import { toast } from "sonner";
import { EvidenceButton } from "@/components/evidence/evidence-button";
import { InsightsArt } from "@/components/illustrations/scenes";
import { DocSelect } from "@/components/shared/doc-select";
import { LengthControl } from "@/components/shared/length-control";
import { RichText } from "@/components/shared/rich-text";
import { EmptyState, Skeleton, Spinner } from "@/components/shared/empty-state";
import { Page } from "@/components/shared/page";
import { IconTile, SectionHead, StatCard } from "@/components/shared/section";
import { Reasoning } from "@/components/shared/answer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { api } from "@/lib/api";
import { download } from "@/lib/format";
import { pageItem } from "@/lib/evidence";
import type { Length, Overview, SummaryResult } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/providers/workspace-provider";

const arr = <T,>(v: T[] | undefined | null): T[] => (Array.isArray(v) ? v : []);
const METRIC_ICONS = [Target, BarChart3, ShieldAlert];
const METRIC_TINT = ["bg-primary-soft text-primary", "bg-success-soft text-success", "bg-orange-500/12 text-orange-500"];

function Bullets({ icon: Icon, title, items, tone }: { icon: typeof Lightbulb; title: string; items: string[]; tone: string }) {
  if (!items.length) return null;
  return (
    <Card><CardContent>
      <h3 className="mb-3 flex items-center gap-2 text-sm font-bold"><Icon className={cn("h-4 w-4", tone)} />{title}</h3>
      <ul className="space-y-2 text-[13.5px] leading-relaxed">{items.map((t, i) => <li key={i} className="flex gap-2.5"><i className={cn("mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-current", tone)} /><span>{t}</span></li>)}</ul>
    </CardContent></Card>
  );
}

function Placeholder() {
  return (
    <div className="grid gap-4 md:grid-cols-3" aria-hidden>
      {["Executive summary", "Key figures & charts", "Document outline"].map((t) => (
        <Card key={t}><CardContent className="space-y-3"><h3 className="text-sm font-bold">{t}</h3><Skeleton /><Skeleton className="w-4/5" /><Skeleton className="w-3/5" /><Skeleton className="w-4/5" /></CardContent></Card>
      ))}
    </div>
  );
}

export function Insights() {
  const { ready, prefs, openEvidence, askQuestion, sel, status } = useWorkspace();
  const router = useRouter();
  const [target, setTarget] = useState(() => (sel.length === 1 ? sel[0] : ""));
  const [ov, setOv] = useState<(Overview & { error?: string }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [allMetrics, setAllMetrics] = useState(false);
  const [len, setLen] = useState<Length>("balanced");
  const [sums, setSums] = useState<Record<string, SummaryResult | "error">>({}); // executive summaries already written, per document and length
  const doc = ready.find((d) => d.id === target);
  const enriching = !!doc?.enriching; // the AI pass is still running in the background

  const load = useCallback((refresh = false) => {
    if (!target) return;
    setBusy(true);
    if (refresh) setSums({});
    api<Overview>(`/documents/${target}/overview${refresh ? "?refresh=true" : ""}`).then(setOv).catch((e) => setOv({ error: e.message } as Overview & { error: string })).finally(() => setBusy(false));
  }, [target]);
  useEffect(() => { setOv(null); setAllMetrics(false); setSums({}); if (doc) load(); }, [target, !!doc, prefs.ai_summaries, enriching]); // eslint-disable-line react-hooks/exhaustive-deps
  const sumKey = `${target}:${len}`;
  useEffect(() => { // the executive summary at the chosen length (balanced is the overview's own; short and detailed are written on request)
    if (!ov || ov.error || sums[sumKey]) return;
    api<SummaryResult>(`/documents/${target}/summary?length=${len}`).then((r) => setSums((s) => ({ ...s, [sumKey]: r }))).catch(() => setSums((s) => ({ ...s, [sumKey]: "error" })));
  }, [ov, sumKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const exportReport = async () => {
    try {
      const r = await fetch(`/api/documents/${target}/report`, { credentials: "same-origin" });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || "Export failed");
      download(`${doc?.name.replace(/\.[^.]+$/, "") || "document"}-report.md`, await r.text(), "text/markdown");
    } catch (e) { toast.error(e instanceof Error ? e.message : "Export failed"); }
  };
  const open = (page: number) => openEvidence([pageItem(target, doc?.name ?? "", page)]);

  const picker = (
    <div className="flex flex-wrap items-center gap-3">
      <DocSelect docs={ready} value={doc ? target : ""} onChange={setTarget} className="min-w-[260px] max-w-xl flex-1" />
      {!ready.length && <Button variant="secondary" onClick={() => router.push("/documents")}>Upload</Button>}
      {doc && <>
        <Button variant="secondary" onClick={exportReport} disabled={!ov || !!ov.error}><Download />Export report</Button>
        <Button disabled={busy} onClick={() => load(true)}><RefreshCw className={cn(busy && "animate-spin")} />{busy ? "Analysing…" : "Re-analyse"}</Button>
      </>}
    </div>
  );

  const header = { icon: Sparkles, hue: "violet", eyebrow: "Insights", art: <InsightsArt className="w-full" />, title: "Understand any document in minutes.", description: "An executive summary at the length you need, key metrics, risks, recommendations and a structured outline — every claim linked back to its page." } as const;
  if (!doc) return (
    <Page {...header}>
      <Card><CardContent className="space-y-3"><SectionHead icon={FileText} title="Select document" description="Pick a document from your library to analyse." />{picker}</CardContent></Card>
      <Placeholder />
    </Page>
  );

  const metrics = arr(ov?.key_metrics).filter((m) => m && typeof m === "object");
  const ai = ov?.summary_method === "ai";
  const sm = sums[sumKey];
  return (
    <Page {...header}>
      <Card><CardContent className="py-4">{picker}</CardContent></Card>
      {!ov ? <Spinner label="Analysing document" /> : ov.error ? <EmptyState title="Not available" text={ov.error} /> : (
        <>
          {ov.stats && (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <StatCard icon={FileText} tint="primary" label="Document type" value={<span className="text-xl capitalize">{prefs.auto_detect ? ov.document_type : "Document"}</span>} hint={prefs.auto_detect ? "Detected from content" : "Auto-detect is off"} />
              <StatCard icon={Type} tint="blue" label="Word count" value={ov.stats.words.toLocaleString()} hint={`~${ov.stats.read_minutes} min read`} />
              <StatCard icon={Table2} tint="green" label="Tables" value={ov.stats.tables} hint="extracted" />
              <StatCard icon={ImageIcon} tint="orange" label="Figures" value={ov.stats.figures} hint="detected" />
            </div>
          )}
          <Card><CardContent className="space-y-3">
            <div className="flex items-start gap-4">
              <IconTile icon={Sparkles} className="h-12 w-12" />
              <div className="min-w-0 flex-1 space-y-3">
                <div className="flex flex-wrap items-center gap-2"><h2 className="text-lg font-extrabold">Executive summary</h2><Badge variant={sm && sm !== "error" && sm.method === "ai" ? "primary" : "default"}><Sparkles className="h-3 w-3" />{sm && sm !== "error" && sm.method === "ai" ? "AI summary" : "Extractive summary"}</Badge>
                  <div className="ml-auto flex flex-wrap items-center gap-2">{sm && sm !== "error" && <small className="text-xs font-semibold text-muted-foreground">{sm.words} words</small>}
                    <LengthControl label="Summary length" value={len} onChange={setLen} hints={{ short: "Two or three sentences", balanced: "The standard executive summary", detailed: "A structured summary of 300–450 words with page references" }} /></div></div>
                {!sm ? <div className="space-y-2" aria-busy><Skeleton /><Skeleton className="w-4/5" /><Skeleton className="w-3/5" /></div>
                  : sm === "error" ? <p className="text-muted-foreground">The summary couldn&apos;t be generated right now.</p>
                  : sm.summary ? <div className="text-[15px] leading-7"><RichText text={sm.summary} /></div> : <p className="text-muted-foreground">No readable text found — this may be a scanned document that needs OCR.</p>}
                {sm && sm !== "error" && sm.evidence.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 border-t pt-3" aria-label="Summary sources">
                    <small className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Sources</small>
                    {sm.evidence.map((e, i) => { const items = sm.evidence.map((x) => ({ doc_id: target, doc_name: doc?.name ?? "", page: x.page, boxes: x.boxes, quote: x.label ? `${x.label} — ${x.sentence}` : x.sentence })); return (
                      <span key={i} className="inline-flex items-center gap-1.5 rounded-full border bg-background py-0.5 pl-3 pr-0.5 text-xs font-semibold text-muted-foreground" title={e.sentence}>{e.label ? `${e.label} · ` : ""}p.{e.page}<EvidenceButton items={items} start={i} /></span>); })}
                  </div>
                )}
                {arr(ov.topics).length > 0 && ai && <div className="flex flex-wrap gap-1.5">{arr(ov.topics).map((t, i) => <Badge key={i} variant="info">{t}</Badge>)}</div>}
              </div>
            </div>
            {enriching && prefs.ai_summaries && <div className="flex items-center gap-2 rounded-lg bg-primary-soft px-3.5 py-2.5 text-sm text-primary"><RefreshCw className="h-4 w-4 animate-spin" />The AI is still analysing this document — this page updates by itself when it&apos;s done.</div>}
            {!ai && !enriching && (
              <div className="flex flex-wrap items-center gap-3 rounded-lg bg-warning-soft px-3.5 py-2.5 text-sm text-warning"><AlertTriangle className="h-4 w-4" />
                <span className="flex-1">{!prefs.ai_summaries ? "AI-generated summaries are turned off in Settings." : doc?.enrich_pending ? `This is an extractive summary for now. The AI summary appears automatically once the model is available${status?.llm.detail ? ` (${status.llm.detail.replace(/\.$/, "")})` : ""}.` : "The model couldn't produce an AI summary, so this is an extractive one. Re-analyse to try again."}</span>
                <Button variant="secondary" size="sm" onClick={() => router.push("/settings")}>Open Settings<ArrowRight /></Button></div>
            )}
          </CardContent></Card>

          {metrics.length > 0 && (
            <Card><CardContent className="space-y-4">
              <SectionHead icon={BarChart3} tint="green" title="Key figures & metrics" action={metrics.length > 3 && <Button variant="link" size="sm" onClick={() => setAllMetrics(!allMetrics)}>{allMetrics ? "Show fewer" : "View all metrics"}<ArrowRight /></Button>} />
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {metrics.slice(0, allMetrics ? 12 : 3).map((m, i) => {
                  const Icon = METRIC_ICONS[i % 3];
                  return (
                    <div key={i} className="flex items-center gap-3.5 rounded-xl border bg-card p-4 transition-all hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-card">
                      <i className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-xl", METRIC_TINT[i % 3])}><Icon className="h-5 w-5" /></i>
                      <div className="min-w-0 flex-1"><span className="block truncate text-xs text-muted-foreground">{m.name}</span><b className="block truncate text-xl font-extrabold tabular-nums">{m.value}</b><em className="text-xs not-italic text-muted-foreground">p. {m.page}</em></div>
                      <EvidenceButton items={[{ doc_id: target, doc_name: doc?.name ?? "", page: m.page || 1, boxes: m.boxes ?? [], quote: `${m.name}: ${m.value}` }]} label={m.boxes?.length ? "Evidence" : "View page"} />
                    </div>
                  );
                })}
              </div>
            </CardContent></Card>
          )}

          {(arr(ov.key_findings).length + arr(ov.risks).length + arr(ov.opportunities).length + arr(ov.recommendations).length > 0) && (
            <div className="grid gap-4 md:grid-cols-2">
              <Bullets icon={Lightbulb} title="Key findings" items={arr(ov.key_findings)} tone="text-primary" />
              <Bullets icon={ShieldAlert} title="Risks and gaps" items={arr(ov.risks)} tone="text-destructive" />
              <Bullets icon={Rocket} title="Opportunities" items={arr(ov.opportunities)} tone="text-success" />
              <Bullets icon={ListChecks} title="Recommendations" items={arr(ov.recommendations)} tone="text-warning" />
            </div>
          )}
          <Reasoning steps={arr(ov.reasoning)} label="How the model analysed this document" />

          {arr(ov.suggested_questions).length > 0 && (
            <Card><CardContent className="space-y-3">
              <SectionHead icon={MessageSquareText} tint="blue" title="Questions worth asking" />
              <div className="grid gap-2 md:grid-cols-2">{arr(ov.suggested_questions).map((q, i) => (
                <button key={i} onClick={() => askQuestion(q)} className="flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-left text-sm font-medium transition-colors hover:border-primary/50 hover:bg-primary-soft"><span>{q}</span><ArrowRight className="h-4 w-4 shrink-0 text-primary" /></button>
              ))}</div>
            </CardContent></Card>
          )}

          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
            <Card><CardContent className="space-y-4">
              <SectionHead icon={FileText} title="Outline" />
              {arr(ov.outline).length === 0 ? <p className="text-sm text-muted-foreground">No headings detected.</p> : (
                <ul className="space-y-0.5">{arr(ov.outline).map((o, i) => <li key={i}><button onClick={() => open(o.page)} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm hover:bg-accent"><i className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary" /><span className="flex-1 truncate">{o.title}</span><small className="text-xs text-muted-foreground">p. {o.page}</small></button></li>)}</ul>
              )}
              {arr(ov.key_entities).length > 0 && <><h4 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Key entities</h4><div className="flex flex-wrap gap-1.5">{arr(ov.key_entities).map((t, i) => <Badge key={i}>{t}</Badge>)}</div></>}
            </CardContent></Card>
            <Card><CardContent className="space-y-4">
              <SectionHead icon={ListChecks} title="Page by page" action={<Button variant="link" size="sm" onClick={() => open(1)}>Go to page<ArrowRight /></Button>} />
              <ul className="max-h-[520px] space-y-0.5 overflow-y-auto pr-1">{Object.entries(ov.page_summaries || {}).map(([p, text]) => {
                const sm = String(text ?? ""), [h, ...rest] = sm.split(" — ");
                return <li key={p}><button onClick={() => open(+p)} className="flex w-full items-start gap-3 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-accent"><b className="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-primary-soft text-xs text-primary">{p}</b><span className="flex-1">{rest.length ? <><strong>{h}</strong> — {rest.join(" — ")}</> : sm}</span></button></li>;
              })}</ul>
            </CardContent></Card>
          </div>
        </>
      )}
    </Page>
  );
}
