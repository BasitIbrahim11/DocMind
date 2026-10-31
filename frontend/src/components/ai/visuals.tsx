"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { BarChart3, FileText, Grid3x3, Image as ImageIcon, List, Send, Settings, SlidersHorizontal } from "lucide-react";
import { EvidenceButton } from "@/components/evidence/evidence-button";
import { Answer, AskBar, Reasoning, Thinking, UserBubble, askDocs } from "@/components/shared/answer";
import { EmptyState, Spinner } from "@/components/shared/empty-state";
import { HeroCard } from "@/components/shared/hero";
import { LengthControl } from "@/components/shared/length-control";
import { SectionCard } from "@/components/shared/page";
import { VisualArt } from "@/components/illustrations/scenes";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, post } from "@/lib/api";
import type { AskResult, Figure, FigureAnalysis, Length } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/providers/workspace-provider";
import { FeatureCards, SelectCard } from "./ai-shell";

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
const DEPTH_HINT: Record<Length, string> = {
  short: "Type, title, a two-sentence description and the values that can be read.",
  balanced: "Adds a fuller description, the trend and two or three key insights.",
  detailed: "Step-by-step reading of axes and values, anomalies and why the figure matters.",
};
const DEPTH_NAME: Record<Length, string> = { short: "Short", balanced: "Balanced", detailed: "Detailed" };
const LAYOUT = "docmind.visuals.layout";

type FigAsk = { answer: string; reasoning?: string[] };
interface CardProps {
  doc: string; docName: string; f: Figure; a: FigureAnalysis | null; depth: Length; busy: boolean; layout: "grid" | "list";
  asked?: FigAsk | null; asking: boolean; onAnalyze: () => void; onAsk: (q: string) => void;
}

/** One figure: preview, evidence button, the analysis at the chosen depth and a question box. State lives in the page, so switching layout never loses it. */
function FigureCard({ doc, docName, f, a, depth, busy, layout, asked, asking, onAnalyze, onAsk }: CardProps) {
  const [q, setQ] = useState("");
  const image = `/api/documents/${doc}/visuals/${f.page}/${f.index}/image`;
  const item = { doc_id: doc, doc_name: docName, page: f.page, boxes: [f.bbox], quote: f.caption || undefined };
  const done = a?.method === "vlm" ? a.depth ?? "detailed" : null;
  return (
    <article className={cn("surface overflow-hidden transition-shadow hover:shadow-pop", layout === "list" ? "md:grid md:grid-cols-[minmax(220px,300px)_1fr]" : "flex flex-col")}>
      <EvidenceFrame item={item} src={image} alt={`Figure on page ${f.page}`} grid={layout === "grid"} />
      <div className="flex min-w-0 flex-1 flex-col gap-3 p-5 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <b>Page {f.page}{a?.type ? " · " + a.type : ""}</b>
          <Badge variant={done ? "success" : "default"} className="ml-auto">{done ? `${DEPTH_NAME[done]} analysis` : "Basic"}</Badge>
        </div>
        {(a?.title || f.caption) && <p className="font-medium text-muted-foreground">{a?.title || f.caption}</p>}
        {a?.description && <p className={cn(layout === "grid" && "line-clamp-4")}>{a.description}</p>}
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
        <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
          <Button variant="secondary" size="sm" disabled={busy} onClick={onAnalyze}>{busy ? "Analysing…" : done === depth ? `Re-analyse (${DEPTH_NAME[depth]})` : `Analyse · ${DEPTH_NAME[depth]}`}</Button>
          <EvidenceButton items={[item]} label="Evidence" />
        </div>
        <div className="flex gap-2"><Input value={q} placeholder="Ask about this figure…" onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && q.trim() && onAsk(q)} className="h-9" /><Button size="icon" className="h-9" disabled={asking || !q.trim()} onClick={() => onAsk(q)} aria-label="Ask"><Send /></Button></div>
        {asking && <Thinking label="Reading the figure…" />}
        {asked && !asking && <div className="rounded-lg bg-primary-soft p-3">{asked.answer}<Reasoning steps={asked.reasoning} /></div>}
      </div>
    </article>
  );
}

function EvidenceFrame({ item, src, alt, grid }: { item: { doc_id: string; doc_name: string; page: number; boxes: number[][] }; src: string; alt: string; grid: boolean }) {
  const { openEvidence } = useWorkspace();
  return (
    <button onClick={() => openEvidence([item])} aria-label={`Open ${alt} in the document`} className={cn("group relative flex items-center justify-center bg-gradient-to-b from-white to-slate-50 p-3", grid ? "aspect-[4/3]" : "min-h-[200px]")}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={alt} className="max-h-72 w-full object-contain transition-transform group-hover:scale-[1.03]" loading="lazy" />
    </button>
  );
}

export function Visuals() {
  const { ready, selReady: ids, setSel, prefs, status } = useWorkspace();
  const router = useRouter();
  const key = ids.join(",");
  const [figs, setFigs] = useState<Record<string, Figure[] | null>>({}); // doc id -> figures, null while loading
  const [analyses, setAnalyses] = useState<Record<string, FigureAnalysis | null>>({}); // every analysis made on this page
  const [asked, setAsked] = useState<Record<string, FigAsk>>({});
  const [working, setWorking] = useState<Record<string, "analyse" | "ask">>({});
  const [depth, setDepth] = useState<Length>("balanced");
  const [layout, setLayoutState] = useState<"grid" | "list">("grid");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState("");
  const [answers, setAnswers] = useState<({ question: string; error?: boolean } & AskResult)[]>([]);
  useEffect(() => { try { if (localStorage.getItem(LAYOUT) === "list") setLayoutState("list"); } catch { /* storage unavailable */ } }, []);
  const setLayout = (l: "grid" | "list") => { setLayoutState(l); try { localStorage.setItem(LAYOUT, l); } catch { /* storage unavailable */ } };
  useEffect(() => {
    ids.filter((i) => !(i in figs)).forEach((i) => {
      setFigs((f) => ({ ...f, [i]: null }));
      api<Figure[]>(`/documents/${i}/visuals`).then((r) => {
        setFigs((f) => ({ ...f, [i]: r }));
        setAnalyses((a) => ({ ...Object.fromEntries(r.map((x) => [`${i}:${x.page}_${x.index}`, x.analysis])), ...a })); // never overwrite an analysis made here
      }).catch(() => setFigs((f) => ({ ...f, [i]: [] })));
    });
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const send = async (text: string) => {
    const question = text.trim();
    if (!question || busy) return;
    if (!ids.length) return setHint("Select at least one document first.");
    setHint(""); setQ(""); setBusy(true);
    try { const r = await askDocs(ids, prefs.answer_length)(question, []); setAnswers((a) => [{ question, ...r }, ...a]); }
    catch (e) { setAnswers((a) => [{ question, answer: "Error: " + (e instanceof Error ? e.message : "request failed"), error: true }, ...a]); }
    setBusy(false);
  };
  const analyse = async (doc: string, f: Figure) => {
    const k = `${doc}:${f.page}_${f.index}`;
    setWorking((w) => ({ ...w, [k]: "analyse" }));
    try { const r = await post<FigureAnalysis>(`/documents/${doc}/visuals/${f.page}/${f.index}/analyze`, { depth }); setAnalyses((a) => ({ ...a, [k]: r })); } catch { /* keep the previous analysis */ }
    setWorking(({ [k]: _, ...w }) => w);
  };
  const askFigure = async (doc: string, f: Figure, question: string) => {
    const k = `${doc}:${f.page}_${f.index}`;
    setWorking((w) => ({ ...w, [k]: "ask" }));
    try { const r = await post<FigAsk>(`/documents/${doc}/visuals/${f.page}/${f.index}/ask`, { question }); setAsked((x) => ({ ...x, [k]: r })); }
    catch (e) { setAsked((x) => ({ ...x, [k]: { answer: e instanceof Error ? e.message : "Request failed" } })); }
    setWorking(({ [k]: _, ...w }) => w);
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
        <div className="w-full space-y-5">
          <HeroCard icon={BarChart3} hue="cyan" eyebrow="Visual Intelligence" art={<VisualArt className="w-full" />}
            title={<>See what your charts<br />and figures <span className="text-primary">really say.</span></>}
            description="Images, charts and tables are found, cropped and read by the vision model: values extracted, trends explained, questions answered — each with an Evidence button to the exact region." />
          <SelectCard docs={ready} value={ids} onChange={change} hint={hint} count subtitle="Choose one or more documents from your library" />
          {status && !status.llm.available && <p className="rounded-xl bg-warning-soft px-4 py-2.5 text-sm font-medium text-warning">The vision model isn&apos;t available right now, so figures get basic OCR descriptions only.</p>}
          {ids.length === 0 ? (
            <FeatureCards items={FEATURES} onPick={(t) => (ids.length ? void send(PROMPTS[t]) : setHint("Select at least one document first."))} />
          ) : (
            <>
              <SectionCard icon={SlidersHorizontal} tint="blue" title="Analysis options" description="Depth applies to the next analysis you run; existing results stay as they are."
                action={
                  <div className="flex rounded-xl border bg-muted/60 p-0.5" role="group" aria-label="Figure layout">
                    {([["grid", Grid3x3, "Grid view"], ["list", List, "List view"]] as const).map(([k, Icon, label]) => (
                      <button key={k} aria-label={label} aria-pressed={layout === k} title={label} onClick={() => setLayout(k)} className={cn("grid h-8 w-9 place-items-center rounded-[10px] transition-colors", layout === k ? "bg-card text-primary shadow-card" : "text-muted-foreground hover:text-foreground")}><Icon className="h-4 w-4" /></button>
                    ))}
                  </div>}>
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                  <LengthControl label="Analysis depth" value={depth} onChange={setDepth} hints={DEPTH_HINT} />
                  <p className="min-w-[220px] flex-1 text-[13px] text-muted-foreground">{DEPTH_HINT[depth]}</p>
                  {loaded && <Badge variant="outline">{total} figure{total === 1 ? "" : "s"} · {ids.length} document{ids.length === 1 ? "" : "s"}</Badge>}
                </div>
              </SectionCard>
              {(answers.length > 0 || busy) && (
                <div className="space-y-5">
                  {busy && <Thinking />}
                  {answers.map((a, i) => <div key={i} className="space-y-3"><UserBubble text={a.question} /><Answer m={a} onFollow={(f) => void send(f)} /></div>)}
                </div>
              )}
              {docs.map((d) => (
                <section key={d.id} className="space-y-3">
                  {ids.length > 1 && <h3 className="flex items-center gap-2 text-sm font-bold"><FileText className="h-4 w-4 text-primary" />{d.name}{figs[d.id] && <small className="font-normal text-muted-foreground">{figs[d.id]!.length} figure{figs[d.id]!.length === 1 ? "" : "s"}</small>}</h3>}
                  {!figs[d.id] ? <Spinner label={`Finding charts and figures in ${d.name}`} /> : figs[d.id]!.length === 0 ? (
                    <div className="surface"><EmptyState icon={BarChart3} title="No charts or figures found" text={`${d.name} has no embedded images or vector charts.`} /></div>
                  ) : (
                    <div className={cn("grid gap-4", layout === "grid" ? "sm:grid-cols-2 2xl:grid-cols-3" : "grid-cols-1")}>
                      {figs[d.id]!.map((f) => {
                        const k = `${d.id}:${f.page}_${f.index}`;
                        return <FigureCard key={k} doc={d.id} docName={d.name} f={f} a={analyses[k] ?? null} depth={depth} layout={layout} busy={working[k] === "analyse"}
                          asking={working[k] === "ask"} asked={asked[k]} onAnalyze={() => void analyse(d.id, f)} onAsk={(question) => void askFigure(d.id, f, question)} />;
                      })}
                    </div>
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
