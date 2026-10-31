"use client";
import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Download, EyeOff, ScanLine, ShieldAlert, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { DocSelect } from "@/components/shared/doc-select";
import { EmptyState } from "@/components/shared/empty-state";
import { Page, SectionCard } from "@/components/shared/page";
import { SectionHead, StatCard } from "@/components/shared/section";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { api, post, postBlob } from "@/lib/api";
import { download } from "@/lib/format";
import { pageItem } from "@/lib/evidence";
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

  return (
    <Page icon={ShieldCheck} tint="purple" title="Privacy Scan" width="max-w-5xl"
      description="Finds emails, phones, payment cards (Luhn-checked), IBANs, national IDs, dates of birth — plus names and addresses with the model — and redacts them. Everything runs locally.">
      <SectionCard icon={ScanLine} tint="purple" title="Document to scan" description="Pick a document, then scan it. Results are kept until you re-scan.">
        <div className="flex flex-wrap gap-3"><DocSelect docs={ready} value={doc ? target : ""} onChange={setTarget} className="min-w-[260px] flex-1" /><Button size="lg" className="h-11" disabled={!doc || !!busy} onClick={scan}><ScanLine />{busy === "scan" ? "Scanning…" : res ? "Re-scan" : "Scan document"}</Button></div>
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
          <Card><CardContent className="space-y-4">
            <SectionHead icon={ShieldAlert} tint="red" title="Findings" description="Values are masked here — the redacted PDF removes them from the file itself." action={
              <Button variant="secondary" disabled={!res.items.length || !!busy} onClick={redact}><Download />{busy === "redact" ? "Redacting…" : "Download redacted PDF"}</Button>} />
            {res.items.length === 0 ? <EmptyState icon={CheckCircle2} title="Nothing sensitive found" text="No personal or financial identifiers were detected in this document." /> : (
              <div className="overflow-x-auto"><table className="w-full min-w-[560px] text-sm">
                <thead><tr className="text-left text-xs font-bold uppercase tracking-wide text-muted-foreground"><th className="p-2">Type</th><th className="p-2">Value</th><th className="p-2">Severity</th><th className="p-2">Found</th><th className="p-2">Pages</th></tr></thead>
                <tbody className="divide-y">{res.items.map((g, i) => (
                  <tr key={i} className="hover:bg-accent/50">
                    <td className="p-2 font-semibold">{g.label}</td><td className="p-2 font-mono text-[13px]">{g.preview}</td>
                    <td className="p-2"><Badge variant={SEV[g.severity]}>{g.severity}</Badge></td><td className="p-2 tabular-nums">×{g.count}</td>
                    <td className="p-2"><div className="flex flex-wrap gap-1">{g.pages.slice(0, 8).map((p) => <button key={p} onClick={() => openEvidence([pageItem(target, doc.name, p)])} className={cn("rounded-md bg-muted px-1.5 py-0.5 text-xs font-semibold hover:bg-primary-soft hover:text-primary")}>{p}</button>)}{g.pages.length > 8 && <span className="text-xs text-muted-foreground">+{g.pages.length - 8}</span>}</div></td>
                  </tr>))}</tbody>
              </table></div>
            )}
          </CardContent></Card>
        </>
      )}
      {!res && !busy && <Card><EmptyState icon={ShieldCheck} title={doc ? "Ready to scan" : "Select a document"} text={doc ? "Press “Scan document” to look for personal data." : "Pick a document from your library to check it for sensitive information."} /></Card>}
    </Page>
  );
}
