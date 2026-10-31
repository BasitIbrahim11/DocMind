"use client";
import { useMemo, useState } from "react";
import { CalendarClock, Eye, RefreshCw } from "lucide-react";
import { EmptyState, Spinner } from "@/components/shared/empty-state";
import { MultiDocSelect } from "@/components/shared/doc-select";
import { Hero } from "@/components/shared/section";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { post } from "@/lib/api";
import type { TimelineEvent, TimelineResult } from "@/lib/types";
import { useWorkspace } from "@/providers/workspace-provider";

const CATEGORY: Record<string, "primary" | "success" | "warning" | "destructive" | "info" | "default"> = {
  milestone: "primary", financial: "success", deadline: "warning", legal: "destructive", meeting: "info", other: "default", event: "default",
};
const fmtDate = (e: TimelineEvent) => {
  const d = new Date(e.date + "T00:00:00");
  return e.precision === "year" ? String(d.getFullYear()) : d.toLocaleDateString("en-US", e.precision === "month" ? { month: "long", year: "numeric" } : { month: "short", day: "numeric", year: "numeric" });
};

export function Timeline() {
  const { ready, selReady, setSel, openViewer } = useWorkspace();
  const [res, setRes] = useState<TimelineResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [cat, setCat] = useState("all");

  const run = async (refresh = false) => {
    setBusy(true); setErr("");
    try { setRes(await post<TimelineResult>("/timeline", { doc_ids: selReady, refresh })); } catch (e) { setErr(e instanceof Error ? e.message : "Could not build the timeline"); }
    setBusy(false);
  };
  const cats = useMemo(() => ["all", ...new Set((res?.events ?? []).map((e) => e.category))], [res]);
  const years = useMemo(() => {
    const g = new Map<string, TimelineEvent[]>();
    (res?.events ?? []).filter((e) => cat === "all" || e.category === cat).forEach((e) => g.set(e.date.slice(0, 4), [...(g.get(e.date.slice(0, 4)) ?? []), e]));
    return [...g.entries()];
  }, [res, cat]);

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <Hero tag={<><CalendarClock className="h-3.5 w-3.5" />Chronology</>} title={<>Every date,<br /><span className="text-primary">in order</span></>}>
        Pulls dated events out of one or more documents — founding dates, deadlines, meetings, contract terms — and lines them up on one timeline. Each event links to the page it came from.
      </Hero>
      <Card><CardContent className="space-y-3">
        <MultiDocSelect docs={ready} value={selReady} onChange={(v) => { setSel(v); setRes(null); }} placeholder={ready.length ? "Select one or more documents…" : "No documents ready yet"} />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">{res ? `${res.events.length} event${res.events.length === 1 ? "" : "s"} · ${res.method === "ai" ? "refined by the AI model" : "pattern-based (AI model unavailable)"}` : "Select documents, then build the timeline."}</p>
          <div className="flex gap-2">
            {res && <Button variant="secondary" disabled={busy} onClick={() => run(true)}><RefreshCw className={busy ? "animate-spin" : ""} />Rebuild</Button>}
            <Button disabled={busy || !selReady.length} onClick={() => run()}><CalendarClock />{busy ? "Building…" : "Build timeline"}</Button>
          </div>
        </div>
        {err && <p role="alert" className="text-sm font-medium text-destructive">{err}</p>}
      </CardContent></Card>

      {busy && <Spinner label="Reading dates from your documents…" />}
      {!busy && res && res.events.length === 0 && <Card><EmptyState icon={CalendarClock} title="No dated events found" text="These documents don't mention specific dates." /></Card>}
      {!busy && res && res.events.length > 0 && (
        <>
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter by category">
            {cats.map((c) => <button key={c} role="tab" aria-selected={cat === c} onClick={() => setCat(c)} className={`rounded-full border px-3.5 py-1.5 text-[13px] font-semibold capitalize transition-colors ${cat === c ? "border-primary bg-primary-soft text-primary" : "text-muted-foreground hover:border-primary/40"}`}>{c}</button>)}
          </div>
          <ol className="space-y-8">
            {years.map(([year, events]) => (
              <li key={year}>
                <h3 className="mb-3 text-2xl font-extrabold tracking-tight text-primary">{year}</h3>
                <ul className="space-y-3 border-l-2 pl-6">
                  {events.map((e, i) => (
                    <li key={i} className="relative">
                      <i className="absolute -left-[33px] top-4 h-3 w-3 rounded-full bg-primary ring-4 ring-background" />
                      <Card><CardContent className="space-y-2 !py-4">
                        <div className="flex flex-wrap items-center gap-2"><b className="text-[13px] text-primary">{fmtDate(e)}</b><Badge variant={CATEGORY[e.category] ?? "default"} className="capitalize">{e.category}</Badge>
                          <button onClick={() => openViewer({ doc_id: e.doc_id, doc_name: e.doc_name, page: e.page })} className="ml-auto inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold text-muted-foreground hover:border-primary hover:text-primary"><Eye className="h-3 w-3" /><span className="max-w-[180px] truncate">{e.doc_name}</span> · p.{e.page}</button></div>
                        <h4 className="text-[15px] font-bold leading-snug">{e.title}</h4>
                        {e.detail && e.detail !== e.title && <p className="text-sm text-muted-foreground">{e.detail}</p>}
                      </CardContent></Card>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}
