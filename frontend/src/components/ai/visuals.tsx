"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { BarChart3, FileText, Image as ImageIcon, Send, Settings } from "lucide-react";
import { Answer, AskBar, Reasoning, Thinking, UserBubble, askDocs } from "@/components/shared/answer";
import { PageHeader } from "@/components/shared/page";
import { EmptyState, Spinner } from "@/components/shared/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, post } from "@/lib/api";
import type { AskResult, Figure } from "@/lib/types";
import { useWorkspace } from "@/providers/workspace-provider";
import { Art, FeatureCards, SelectCard } from "./ai-shell";

const list = (x: unknown): string[] => (Array.isArray(x) ? x.map(String) : x ? [String(x)] : []); // model output may be a string instead of a list

const FEATURES: [typeof FileText, string, string, string][] = [
  [ImageIcon, "#7c5cf0", "Understand figures", "Get explanations for charts, graphs and images"],
  [FileText, "#22a06b", "Summarize visual content", "Extract key insights from complex visuals"],
  [BarChart3, "#3b82f6", "Analyze tables & charts", "Quickly interpret data and visual patterns"],
];
const PROMPTS: Record<string, string> = {
  "Understand figures": "Explain each chart, graph and image in these documents and what it shows.",
  "Summarize visual content": "Summarize the key insights from the charts, figures and images in these documents.",
  "Analyze tables & charts": "Interpret the data and trends in the tables and charts, and point out anything unusual.",
};

function FigureCard({ doc, f, onOpen }: { doc: string; f: Figure; onOpen: () => void }) {
  const [a, setA] = useState(f.analysis);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState("");
  const [ans, setAns] = useState<{ answer: string; reasoning?: string[] } | null>(null);
  const [asking, setAsking] = useState(false);
  const base = `/documents/${doc}/visuals/${f.page}/${f.index}`;
  const analyze = async () => { setBusy(true); try { setA(await post<Figure["analysis"]>(base + "/analyze")); } catch { /* keep previous */ } setBusy(false); };
  const ask = async () => {
    if (!q.trim()) return;
    setAsking(true);
    try { setAns(await post(base + "/ask", { question: q })); } catch (e) { setAns({ answer: e instanceof Error ? e.message : "Request failed" }); }
    setAsking(false);
  };
  return (
    <div className="surface grid overflow-hidden md:grid-cols-[minmax(220px,300px)_1fr]">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <button onClick={onOpen} className="group relative flex items-center justify-center bg-white p-3"><img src={`/api${base}/image`} alt={`Figure on page ${f.page}`} className="max-h-72 w-full object-contain transition-transform group-hover:scale-[1.02]" loading="lazy" /></button>
      <div className="space-y-3 p-5 text-sm">
        <div className="flex items-center justify-between gap-2"><b>Page {f.page}{a?.type ? " · " + a.type : ""}</b><Badge variant={a?.method === "vlm" ? "success" : "default"}>{a?.method === "vlm" ? (a.depth === "quick" ? "Quick scan" : "AI analysed") : "Basic"}</Badge></div>
        {(a?.title || f.caption) && <p className="text-muted-foreground">{a?.title || f.caption}</p>}
        {a?.description && <p>{a.description}</p>}
        <Reasoning steps={list(a?.reasoning)} label="Model reasoning" />
        {a?.relevance && <p><b>Why it matters:</b> {a.relevance}</p>}
        {list(a?.anomalies).length > 0 && <p className="text-warning">Anomalies: {list(a?.anomalies).join("; ")}</p>}
        {a?.trend && <p><b>Trend:</b> {a.trend}</p>}
        {list(a?.key_insights).length > 0 && <ul className="ml-5 list-disc space-y-1">{list(a?.key_insights).map((k, i) => <li key={i}>{k}</li>)}</ul>}
        {(Array.isArray(a?.series) ? a!.series! : []).map((s, i) => (
          <table key={i} className="w-full max-w-sm overflow-hidden rounded-lg border text-[13px]"><thead className="bg-muted/60 text-left"><tr><th colSpan={2} className="p-2">{s.name}</th></tr></thead>
            <tbody className="divide-y">{(Array.isArray(s.points) ? s.points : []).map((p, j) => <tr key={j}><td className="p-2">{p.label}</td><td className="p-2 text-right tabular-nums">{p.value}</td></tr>)}</tbody></table>
        ))}
        {a?.ocr_text && <details><summary className="cursor-pointer text-muted-foreground">Text in figure</summary><p className="mt-1 text-muted-foreground">{a.ocr_text}</p></details>}
        <Button variant="secondary" size="sm" disabled={busy} onClick={analyze}>{busy ? "Analysing…" : a?.method === "vlm" && a.depth !== "quick" ? "Re-analyse" : "Full analysis"}</Button>
        <div className="flex gap-2"><Input value={q} placeholder="Ask about this figure…" onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && ask()} className="h-9" /><Button size="icon" className="h-9" disabled={asking} onClick={ask} aria-label="Ask"><Send /></Button></div>
        {asking && <Thinking label="Reading the figure…" />}
        {ans && !asking && <div className="rounded-lg bg-primary-soft p-3">{ans.answer}<Reasoning steps={ans.reasoning} /></div>}
      </div>
    </div>
  );
}

export function Visuals() {
  const { ready, selReady: ids, setSel, openViewer, prefs, status } = useWorkspace();
  const router = useRouter();
  const key = ids.join(",");
  const [figs, setFigs] = useState<Record<string, Figure[] | null>>({}); // doc id -> figures, null while loading
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState("");
  const [answers, setAnswers] = useState<({ question: string; error?: boolean } & AskResult)[]>([]);
  useEffect(() => {
    ids.filter((i) => !(i in figs)).forEach((i) => {
      setFigs((f) => ({ ...f, [i]: null }));
      api<Figure[]>(`/documents/${i}/visuals`).then((r) => setFigs((f) => ({ ...f, [i]: r }))).catch(() => setFigs((f) => ({ ...f, [i]: [] })));
    });
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const send = async (text: string) => {
    const question = text.trim();
    if (!question || busy) return;
    if (!ids.length) return setHint("Select at least one document first.");
    setHint(""); setQ(""); setBusy(true);
    try { const r = await askDocs(ids)(question, []); setAnswers((a) => [{ question, ...r }, ...a]); }
    catch (e) { setAnswers((a) => [{ question, answer: "Error: " + (e instanceof Error ? e.message : "request failed"), error: true }, ...a]); }
    setBusy(false);
  };
  const change = (v: string[]) => { setSel(v); if (v.length) setHint(""); };

  if (!prefs.visual_ai) return (
    <EmptyState icon={BarChart3} title="Visual intelligence is turned off" text="Charts and figures analysis is disabled in your Settings." className="py-24"><Button onClick={() => router.push("/settings")}><Settings />Open Settings</Button></EmptyState>
  );
  const docs = ids.map((i) => ready.find((d) => d.id === i)!).filter(Boolean);
  const total = docs.reduce((a, d) => a + (figs[d.id]?.length || 0), 0);
  const loaded = docs.every((d) => figs[d.id]);
  return (
    <div className="flex h-full flex-col">
      <div className="flex-1 space-y-5 overflow-y-auto px-4 py-6 md:px-8">
        <div className="mx-auto max-w-5xl space-y-5">
          <PageHeader icon={BarChart3} tint="green" title="Visual Intelligence" description="Charts, figures and images understood: values read, trends explained, questions answered." />
          <SelectCard docs={ready} value={ids} onChange={change} hint={hint} />
          {ids.length === 0 ? (
            <div className="space-y-6">
              <section className="surface space-y-4 card-pad text-center">
                <Art src="/visual-art.png" className="mx-auto h-40" />
                <h2 className="text-[28px] font-extrabold leading-tight tracking-tight">Select document(s) to <span className="text-primary">get started</span></h2>
                <p className="mx-auto max-w-xl text-[15px] text-muted-foreground">Choose one or more documents from your library and explore their charts, figures and images with AI-powered insights.</p>
                {status && !status.llm.available && <p className="text-sm text-warning">The vision model isn&apos;t available right now, so figures get basic OCR descriptions only.</p>}
              </section>
              <div className="text-left"><FeatureCards items={FEATURES} onPick={(t) => (ids.length ? void send(PROMPTS[t]) : setHint("Select at least one document first."))} /></div>
            </div>
          ) : (
            <>
              {(answers.length > 0 || busy) && (
                <div className="space-y-5">
                  {busy && <Thinking />}
                  {answers.map((a, i) => <div key={i} className="space-y-3"><UserBubble text={a.question} /><Answer m={a} onFollow={(f) => void send(f)} /></div>)}
                </div>
              )}
              {loaded && <p className="text-sm text-muted-foreground">{total} figure{total === 1 ? "" : "s"} across {ids.length} document{ids.length === 1 ? "" : "s"}</p>}
              {docs.map((d) => (
                <section key={d.id} className="space-y-3">
                  {ids.length > 1 && <h3 className="flex items-center gap-2 text-sm font-bold"><FileText className="h-4 w-4 text-primary" />{d.name}{figs[d.id] && <small className="font-normal text-muted-foreground">{figs[d.id]!.length} figure{figs[d.id]!.length === 1 ? "" : "s"}</small>}</h3>}
                  {!figs[d.id] ? <Spinner label={`Finding charts and figures in ${d.name}`} /> : figs[d.id]!.length === 0 ? (
                    <div className="surface"><EmptyState icon={BarChart3} title="No charts or figures found" text={`${d.name} has no embedded images or vector charts.`} /></div>
                  ) : (
                    <div className="space-y-4">{figs[d.id]!.map((f) => <FigureCard key={f.page + "_" + f.index} doc={d.id} f={f} onOpen={() => openViewer({ doc_id: d.id, doc_name: d.name, page: f.page, bbox: f.bbox })} />)}</div>
                  )}
                </section>
              ))}
            </>
          )}
        </div>
      </div>
      <AskBar value={q} onChange={(v) => { setQ(v); if (hint) setHint(""); }} onSend={() => void send(q)} busy={busy} placeholder="Ask a question about your selected document(s)…" />
    </div>
  );
}
