"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeftRight, BarChart3, Files, FileSearch, Scale, Send } from "lucide-react";
import { DocSelect } from "@/components/shared/doc-select";
import { Thread, useChat } from "@/components/shared/answer";
import { Hero, IconTile } from "@/components/shared/section";
import { EmptyState } from "@/components/shared/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { post } from "@/lib/api";
import type { AskResult, CompareResult } from "@/lib/types";
import { useWorkspace } from "@/providers/workspace-provider";

const STARTERS = ["What are the main differences between these documents?", "Which document is more recent or more complete?", "Do any numbers or conclusions contradict each other?", "What was added or removed in B compared to A?"];

function CompareChat({ a, b }: { a: string; b: string }) {
  const chat = useChat((question, history) => post<AskResult>("/compare/ask", { a, b, question, history }));
  const [q, setQ] = useState("");
  const send = (t: string) => { setQ(""); void chat.send(t); };
  return (
    <div className="space-y-4">
      {chat.msgs.length === 0 ? (
        <div className="grid gap-2 md:grid-cols-2">{STARTERS.map((s) => <button key={s} onClick={() => send(s)} className="rounded-lg border px-4 py-3 text-left text-sm font-medium transition-colors hover:border-primary/50 hover:bg-primary-soft">{s}</button>)}</div>
      ) : <Thread msgs={chat.msgs} busy={chat.busy} onFollow={send} busyLabel="Comparing the documents…" />}
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (q.trim()) send(q); }}>
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. How do the revenue figures differ between the two documents?" className="h-11" />
        <Button size="lg" disabled={chat.busy || !q.trim()}><Send />Ask</Button>
      </form>
    </div>
  );
}

function Diff({ a, b }: { a: string; b: string }) {
  const [res, setRes] = useState<(CompareResult & { error?: string }) | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true); setRes(null);
    try { setRes(await post<CompareResult>("/compare", { a, b })); } catch (e) { setRes({ error: e instanceof Error ? e.message : "Comparison failed" } as CompareResult & { error: string }); }
    setBusy(false);
  };
  const changed = res?.pages?.filter((p) => p.changed || !p.a_page || !p.b_page) ?? [];
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3"><p className="text-sm text-muted-foreground">Aligns pages by meaning, then diffs the text line by line.</p><Button disabled={busy} onClick={run}>{busy ? "Comparing…" : "Run comparison"}</Button></div>
      {res?.error && <p className="text-sm font-medium text-destructive">{res.error}</p>}
      {res?.pages && (
        <>
          <div className="flex flex-wrap gap-2"><Badge variant="info">Similarity {Math.round(res.similarity * 100)}%</Badge><Badge variant={res.changed_pages ? "warning" : "success"}>{res.changed_pages} changed page{res.changed_pages === 1 ? "" : "s"}</Badge></div>
          {res.summary && <div className="rounded-lg bg-primary-soft p-4 text-sm leading-relaxed">{res.summary}</div>}
          {changed.length === 0 && <p className="text-sm text-muted-foreground">No differences found.</p>}
          {changed.map((p, i) => (
            <div key={i} className="overflow-hidden rounded-xl border">
              <h4 className="flex items-center gap-2 border-b bg-muted/50 px-4 py-2.5 text-[13px] font-bold">A p.{p.a_page ?? "—"} ↔ B p.{p.b_page ?? "—"}<Badge variant="outline">sim {p.similarity}</Badge></h4>
              <div className="divide-y font-mono text-[12.5px]">
                {p.removed.slice(0, 12).map((l, j) => <div key={"r" + j} className="bg-destructive-soft px-4 py-1.5 text-destructive">− {l}</div>)}
                {p.added.slice(0, 12).map((l, j) => <div key={"a" + j} className="bg-success-soft px-4 py-1.5 text-success">+ {l}</div>)}
              </div>
            </div>
          ))}
        </>
      )}
    </div>
  );
}

export function Compare() {
  const { ready } = useWorkspace();
  const router = useRouter();
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const A = ready.some((d) => d.id === a) ? a : "", B = ready.some((d) => d.id === b) ? b : "";
  const ok = !!A && !!B && A !== B;
  const feats = [[Scale, "text-violet-500 bg-violet-500/12", "Identify differences", "Find key changes and compare information"], [FileSearch, "text-success bg-success-soft", "Side-by-side view", "Analyze content with clear comparisons"], [BarChart3, "text-info bg-info-soft", "AI-powered insights", "Get summaries and comparison highlights"]] as const;
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <Hero title={<>Compare documents <span className="text-primary">side by side</span></>}>Select two documents from your library to compare their content, find differences, and get AI-powered insights.</Hero>
      <Card><CardContent className="space-y-4">
        <div className="flex items-center gap-3"><IconTile icon={Files} /><div><h2 className="text-[15px] font-bold">Select documents to compare</h2><p className="text-[13px] text-muted-foreground">Choose two documents from your library</p></div></div>
        <div className="grid items-end gap-3 md:grid-cols-[1fr_auto_1fr]">
          <div className="space-y-1.5"><b className="text-[13px]"><span className="mr-2 rounded-md bg-violet-500/12 px-2 py-0.5 text-violet-500">A</span>Document 1</b><DocSelect docs={ready} value={A} onChange={setA} placeholder="Select document…" disabledIds={B ? [B] : []} /></div>
          <Button variant="secondary" size="icon" className="mx-auto h-11 w-11" disabled={!A && !B} onClick={() => { setA(B); setB(A); }} aria-label="Swap documents"><ArrowLeftRight /></Button>
          <div className="space-y-1.5"><b className="text-[13px]"><span className="mr-2 rounded-md bg-info-soft px-2 py-0.5 text-info">B</span>Document 2</b><DocSelect docs={ready} value={B} onChange={setB} placeholder="Select document…" disabledIds={A ? [A] : []} /></div>
        </div>
        {ready.length < 2 && <p className="text-sm text-muted-foreground">You need at least two ready documents. <button className="font-semibold text-primary hover:underline" onClick={() => router.push("/documents")}>Upload documents</button></p>}
      </CardContent></Card>

      {!ok ? (
        <div className="grid gap-3 md:grid-cols-3">{feats.map(([Icon, tint, t, d]) => <div key={t} className="surface flex items-center gap-4 p-4"><i className={`grid h-12 w-12 shrink-0 place-items-center rounded-xl ${tint}`}><Icon className="h-6 w-6" /></i><div><b className="block text-sm">{t}</b><span className="text-[13px] text-muted-foreground">{d}</span></div></div>)}</div>
      ) : (
        <Tabs defaultValue="ask">
          <TabsList><TabsTrigger value="ask">Ask comparison questions</TabsTrigger><TabsTrigger value="diff">Page-by-page differences</TabsTrigger></TabsList>
          <Card className="mt-3"><CardContent>
            <TabsContent value="ask" className="mt-0"><CompareChat key={A + B} a={A} b={B} /></TabsContent>
            <TabsContent value="diff" className="mt-0"><Diff key={A + B} a={A} b={B} /></TabsContent>
          </CardContent></Card>
        </Tabs>
      )}
      {ready.length === 0 && <EmptyState title="No documents yet" text="Upload at least two documents to compare them." />}
    </div>
  );
}
