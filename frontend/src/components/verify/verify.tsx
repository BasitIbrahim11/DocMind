"use client";
import { useState } from "react";
import { AlertTriangle, BadgeCheck, CheckCircle2, CircleHelp, XCircle } from "lucide-react";
import { EvidenceButton } from "@/components/evidence/evidence-button";
import { EmptyState } from "@/components/shared/empty-state";
import { MultiDocSelect } from "@/components/shared/doc-select";
import { Page } from "@/components/shared/page";
import { SectionHead } from "@/components/shared/section";
import { VerifyArt } from "@/components/illustrations/scenes";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Textarea } from "@/components/ui/input";
import { post } from "@/lib/api";
import { fromClaim } from "@/lib/evidence";
import type { ClaimEvidence, Verdict, VerifyResult } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/providers/workspace-provider";

const VERDICT: Record<Verdict, [string, "success" | "warning" | "destructive" | "default", typeof BadgeCheck, string]> = {
  supported: ["Supported", "success", CheckCircle2, "border-l-success"],
  partially_supported: ["Partially supported", "warning", AlertTriangle, "border-l-warning"],
  contradicted: ["Contradicted", "destructive", XCircle, "border-l-destructive"],
  not_found: ["Insufficient evidence", "default", CircleHelp, "border-l-muted-foreground"],
};
const ROLE: Record<ClaimEvidence["role"], [string, string]> = {
  supporting: ["Supporting passage", "border-primary/40 bg-success-soft/60 text-success"],
  contradicting: ["Contradicting passage", "border-destructive/40 bg-destructive-soft text-destructive"],
  closest: ["Closest passage in the documents", "border-input bg-muted/60 text-muted-foreground"],
};
const EXAMPLE = "Revenue grew from $120 million to $150 million.\nThe contract runs for five years.\nThe company has 5,000 employees.";

export function Verify() {
  const { ready, selReady, setSel } = useWorkspace();
  const [text, setText] = useState("");
  const [res, setRes] = useState<VerifyResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const run = async () => {
    setBusy(true); setErr(""); setRes(null);
    try { setRes(await post<VerifyResult>("/verify", { text, doc_ids: selReady })); } catch (e) { setErr(e instanceof Error ? e.message : "Verification failed"); }
    setBusy(false);
  };
  return (
    <Page icon={BadgeCheck} tint="green" hue="mint" eyebrow="Verify Claims" art={<VerifyArt className="w-full" />} title="Check every claim against the source."
      description="Paste statements — one per line — and DocMind checks each against your documents. Every verdict links to the exact passage it rests on; claims the documents don't cover show no evidence.">
      <Card><CardContent className="space-y-4">
        <SectionHead icon={BadgeCheck} tint="green" title="Claims to verify" description="Up to 12 claims. Use bullets, numbering or plain lines." />
        <MultiDocSelect docs={ready} value={selReady} onChange={setSel} placeholder={ready.length ? "Select the documents to check against…" : "No documents ready yet"} />
        <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={6} maxLength={4000} aria-label="Claims to verify" placeholder={EXAMPLE} />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button className="text-sm font-semibold text-primary hover:underline" onClick={() => setText(EXAMPLE)}>Insert an example</button>
          <Button size="lg" disabled={busy || text.trim().length < 3 || !selReady.length} onClick={run}><BadgeCheck />{busy ? "Verifying…" : "Verify claims"}</Button>
        </div>
        {err && <p role="alert" className="text-sm font-medium text-destructive">{err}</p>}
      </CardContent></Card>

      {res && (
        <>
          <div className="flex flex-wrap gap-2" aria-label="Summary">
            {(Object.keys(VERDICT) as Verdict[]).map((v) => <Badge key={v} variant={VERDICT[v][1]} className="px-3 py-1 text-[13px]">{res.summary[v]} {VERDICT[v][0].toLowerCase()}</Badge>)}
          </div>
          {res.results.length === 0 && <Card><EmptyState title="No claims found" text="Write at least one full statement." /></Card>}
          {res.results.map((r, i) => {
            const [label, tone, Icon, border] = VERDICT[r.verdict];
            const items = r.evidence.map(fromClaim);
            return (
              <Card key={i} className={cn("border-l-4", border)}><CardContent className="space-y-3 !py-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <p className="min-w-0 flex-1 text-[15px] font-semibold leading-snug">&ldquo;{r.claim}&rdquo;</p>
                  <Badge variant={tone}><Icon className="h-3.5 w-3.5" />{label}</Badge>
                </div>
                <p className="text-sm text-muted-foreground">{r.explanation}</p>
                {r.evidence.map((e, j) => (
                  <div key={j} className={cn("flex flex-wrap items-start gap-x-4 gap-y-2 rounded-xl border px-4 py-3", ROLE[e.role][1])}>
                    <div className="min-w-0 flex-1 basis-72">
                      <small className="block text-[11px] font-bold uppercase tracking-wide">{ROLE[e.role][0]} · {e.doc_name} · p.{e.page}</small>
                      <blockquote className="mt-1 text-[13px] italic leading-relaxed text-foreground">“{e.quote}”</blockquote>
                    </div>
                    <EvidenceButton items={items} start={j} />
                  </div>
                ))}
                <div className="flex justify-end"><Badge variant="outline">{r.method === "ai" ? "AI + quote check" : "Keyword check"}</Badge></div>
              </CardContent></Card>
            );
          })}
        </>
      )}
    </Page>
  );
}
