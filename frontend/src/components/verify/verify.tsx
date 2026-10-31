"use client";
import { useState } from "react";
import { AlertTriangle, BadgeCheck, CheckCircle2, CircleHelp, Eye, XCircle } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { MultiDocSelect } from "@/components/shared/doc-select";
import { Hero, SectionHead } from "@/components/shared/section";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Textarea } from "@/components/ui/input";
import { post } from "@/lib/api";
import type { Verdict, VerifyResult } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/providers/workspace-provider";

const VERDICT: Record<Verdict, [string, "success" | "warning" | "destructive" | "default", typeof BadgeCheck, string]> = {
  supported: ["Supported", "success", CheckCircle2, "border-l-success"],
  partially_supported: ["Partially supported", "warning", AlertTriangle, "border-l-warning"],
  contradicted: ["Contradicted", "destructive", XCircle, "border-l-destructive"],
  not_found: ["Not found in documents", "default", CircleHelp, "border-l-muted-foreground"],
};
const EXAMPLE = "Revenue grew from $120 million to $150 million.\nThe contract runs for five years.\nThe company has 5,000 employees.";

export function Verify() {
  const { ready, selReady, setSel, openViewer } = useWorkspace();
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
    <div className="mx-auto max-w-4xl space-y-5">
      <Hero tag={<><BadgeCheck className="h-3.5 w-3.5" />Evidence-based fact-checking</>} title={<>Is it <span className="text-primary">really in</span> the document?</>}>
        Paste statements — one per line — and DocMind checks each against your documents. Every verdict comes with exact quotes that are re-checked against the text, so a claim is never &ldquo;supported&rdquo; by words that aren&apos;t there.
      </Hero>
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
            return (
              <Card key={i} className={cn("border-l-4", border)}><CardContent className="space-y-3 !py-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <p className="min-w-0 flex-1 text-[15px] font-semibold leading-snug">&ldquo;{r.claim}&rdquo;</p>
                  <Badge variant={tone}><Icon className="h-3.5 w-3.5" />{label}</Badge>
                </div>
                <p className="text-sm text-muted-foreground">{r.explanation}</p>
                {r.quotes.map((q, j) => <blockquote key={j} className="rounded-r-lg border-l-4 border-primary/40 bg-muted/50 px-4 py-2 text-[13px] italic leading-relaxed">“{q}”</blockquote>)}
                <div className="flex flex-wrap items-center gap-2">
                  {r.sources.map((s, j) => (
                    <button key={j} onClick={() => openViewer({ doc_id: s.doc_id, doc_name: s.doc_name, page: s.page, bbox: s.bbox })} className="inline-flex max-w-[260px] items-center gap-1.5 rounded-full border bg-background px-2.5 py-1 text-xs font-semibold text-muted-foreground hover:border-primary hover:text-primary"><Eye className="h-3 w-3 shrink-0" /><span className="truncate">{s.doc_name} · p.{s.page}</span></button>
                  ))}
                  <Badge variant="outline" className="ml-auto">{r.method === "ai" ? "AI + quote check" : "Keyword check"}</Badge>
                </div>
              </CardContent></Card>
            );
          })}
        </>
      )}
    </div>
  );
}
