"use client";
import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Download, EyeOff, Gauge, Layers, ScanLine, ShieldAlert, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { DocSelect } from "@/components/shared/doc-select";
import { EmptyState } from "@/components/shared/empty-state";
import { PrivacyArt } from "@/components/illustrations/scenes";
import { Page, SectionCard } from "@/components/shared/page";
import { SectionHead, StatCard } from "@/components/shared/section";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { api, post, postBlob } from "@/lib/api";
import { download } from "@/lib/format";
import type { PrivacyResult } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/providers/workspace-provider";

const RISK = { none: ["No sensitive data", "success"], low: ["Low risk", "success"], medium: ["Medium risk", "warning"], high: ["High risk", "destructive"] } as const;
const SEV = { high: "destructive", medium: "warning", low: "default" } as const;

export function Privacy() {
  const { ready, sel, openEvidence } = useWorkspace();
  const [target, setTarget] = useState(() => (sel.length === 1 ? sel[0] : ""));
  const [res, setRes] = useState<PrivacyResult | null>(null);
  const [busy, setBusy] = useState<"" | "scan" | "redact">("");
  const [err, setErr] = useState("");
  const doc = ready.find((d) => d.id === target);

  useEffect(() => {
    setRes(null); setErr("");
    if (doc) api<PrivacyResult | null>(`/documents/${target}/privacy`).then((r) => r && setRes(r)).catch(() => {});
  }, [target, !!doc]); // eslint-disable-line react-hooks/exhaustive-deps

  const scan = async () => {
    setBusy("scan"); setErr("");
    try { setRes(await post<PrivacyResult>(`/documents/${target}/privacy/scan`)); } catch (e) { setErr(e instanceof Error ? e.message : "Scan failed"); }
    setBusy("");
  };
  const redact = async () => {
    setBusy("redact");
    try {
      const { blob, headers } = await postBlob(`/documents/${target}/privacy/redact`, {});
      download(`${doc!.name.replace(/\.[^.]+$/, "")}-redacted.pdf`, blob, "application/pdf");
      toast.success(`Redacted copy downloaded (${headers.get("X-Redactions") ?? "?"} regions)`);
    } catch (e) { toast.error(e instanceof Error ? e.message : "Redaction failed"); }
    setBusy("");
  };
  const riskLabel = res ? RISK[res.risk][0] : "Not scanned";

  const tone = res?.risk === "high" ? "bg-destructive" : res?.risk === "medium" ? "bg-warning" : "bg-success";
  const kinds = res ? Object.entries(res.by_kind).sort((x, y) => y[1] - x[1]) : [];
  const kindMax = Math.max(1, ...kinds.map(([, n]) => n));
  const labelFor = (k: string) => res?.items.find((i) => i.kind === k)?.label ?? k;

  return (
    <Page icon={ShieldCheck} tint="purple" hue="lavender" eyebrow="Privacy Scan" art={<PrivacyArt className="w-full" />} width="max-w-[1800px]" title="Find personal data before it leaves."
      description="Finds emails, phones, payment cards (Luhn-checked), IBANs, national IDs and dates of birth — plus names and addresses with the model — shows exactly where each one is printed, and redacts them. Everything runs locally.">
      <SectionCard icon={ScanLine} tint="purple" title="Document to scan" description="Pick a document, then scan it. Results are kept until you re-scan.">
        <div className="flex flex-col gap-3 sm:flex-row"><DocSelect docs={ready} value={doc ? target : ""} onChange={setTarget} className="min-w-0 flex-1" /><Button size="lg" className="h-11 sm:px-8" disabled={!doc || !!busy} onClick={scan}><ScanLine />{busy === "scan" ? "Scanning…" : res ? "Re-scan" : "Scan document"}</Button></div>
      </SectionCard>
      {err && <p role="alert" className="text-sm font-medium text-destructive">{err}</p>}

      {res && doc && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard icon={res.risk === "none" || res.risk === "low" ? ShieldCheck : ShieldAlert} tint={res.risk === "high" ? "red" : res.risk === "medium" ? "orange" : "green"} label="Risk level" value={<span className="text-xl">{riskLabel}</span>} hint={`Score ${res.risk_score}/100`} />
            <StatCard icon={AlertTriangle} tint="orange" label="Sensitive values" value={res.total} hint={`${res.items.length} unique`} />
            <StatCard icon={ScanLine} tint="blue" label="Pages scanned" value={res.pages} hint={res.model_assisted ? "Regex + AI model" : "Pattern detectors only"} />
            <StatCard icon={EyeOff} tint="purple" label="Categories" value={Object.keys(res.by_kind).length} hint="Types of personal data" />
          </div>
          <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
            <Card><CardContent className="space-y-4">
              <SectionHead icon={ShieldAlert} tint="red" title="Findings" description="Values are masked here — the redacted PDF removes them from the file itself. A page number opens the page with the value highlighted." action={
                <Button variant="secondary" disabled={!res.items.length || !!busy} onClick={redact}><Download />{busy === "redact" ? "Redacting…" : "Download redacted PDF"}</Button>} />
              {res.items.length === 0 ? <EmptyState icon={CheckCircle2} title="Nothing sensitive found" text="No personal or financial identifiers were detected in this document." /> : (
                <div className="overflow-x-auto"><table className="w-full min-w-[560px] text-sm">
                  <thead><tr className="text-left text-xs font-bold uppercase tracking-wide text-muted-foreground"><th className="p-2.5">Type</th><th className="p-2.5">Value</th><th className="p-2.5">Severity</th><th className="p-2.5">Found</th><th className="p-2.5">Pages</th></tr></thead>
                  <tbody className="divide-y">{res.items.map((g, i) => (
                    <tr key={i} className="hover:bg-accent/50">
                      <td className="p-2.5 font-semibold">{g.label}</td><td className="p-2.5 font-mono text-[13px]">{g.preview}</td>
                      <td className="p-2.5"><Badge variant={SEV[g.severity]}>{g.severity}</Badge></td><td className="p-2.5 tabular-nums">×{g.count}</td>
                      <td className="p-2.5"><div className="flex flex-wrap gap-1">{g.pages.slice(0, 8).map((p) => <button key={p} title={g.boxes?.[p] ? "Open the page with the value highlighted" : "Open the page"} onClick={() => openEvidence([{ doc_id: target, doc_name: doc.name, page: p, boxes: g.boxes?.[p] ?? [], quote: `${g.label}: ${g.preview}` }])} className={cn("rounded-md bg-muted px-2 py-0.5 text-xs font-semibold hover:bg-primary-soft hover:text-primary")}>{p}</button>)}{g.pages.length > 8 && <span className="text-xs text-muted-foreground">+{g.pages.length - 8}</span>}</div></td>
                    </tr>))}</tbody>
                </table></div>
              )}
            </CardContent></Card>
            <div className="space-y-5">
              <SectionCard icon={Gauge} tint={res.risk === "high" ? "red" : res.risk === "medium" ? "orange" : "green"} title="Risk score" description="Weighted by severity of what was found.">
                <div className="space-y-2"><div className="flex items-baseline justify-between"><b className="text-4xl font-extrabold tabular-nums">{res.risk_score}<span className="text-base font-semibold text-muted-foreground"> / 100</span></b><Badge variant={res.risk === "high" ? "destructive" : res.risk === "medium" ? "warning" : "success"}>{riskLabel}</Badge></div>
                  <div className="h-3 overflow-hidden rounded-full bg-secondary" role="meter" aria-label="Risk score" aria-valuemin={0} aria-valuemax={100} aria-valuenow={res.risk_score}><i className={cn("block h-full rounded-full transition-all duration-500", tone)} style={{ width: `${Math.max(res.risk_score, 2)}%` }} /></div></div>
              </SectionCard>
              <SectionCard icon={Layers} tint="purple" title="By category" description="Unique values found, per type of personal data.">
                {kinds.length === 0 ? <p className="text-sm text-muted-foreground">No categories — nothing was detected.</p> : (
                  <ul className="space-y-3">{kinds.map(([k, n]) => (
                    <li key={k} className="space-y-1.5"><div className="flex items-center justify-between text-sm"><b className="font-semibold">{labelFor(k)}</b><span className="tabular-nums text-muted-foreground">{n}</span></div>
                      <div className="h-2 overflow-hidden rounded-full bg-secondary"><i className="block h-full rounded-full bg-primary" style={{ width: `${(n / kindMax) * 100}%` }} /></div></li>))}</ul>
                )}
              </SectionCard>
            </div>
          </div>
        </>
      )}
      {!res && !busy && <Card><EmptyState icon={ShieldCheck} title={doc ? "Ready to scan" : "Select a document"} text={doc ? "Press “Scan document” to look for personal data." : "Pick a document from your library to check it for sensitive information."} /></Card>}
    </Page>
  );
}
