"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, FileText, Highlighter, Info, LayoutGrid, Minus, Plus, ScanSearch, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { boxStyle } from "@/lib/evidence";
import type { DocMeta, EvidenceItem, Side } from "@/lib/types";
import { cn } from "@/lib/utils";

const MIN = 0.5, MAX = 4;
const MARK = {
  none: ["border-amber-500 bg-amber-300/35", "border-amber-500/50 bg-amber-300/15"],
  A: ["border-violet-500 bg-violet-400/30", "border-violet-500/50 bg-violet-400/10"],
  B: ["border-sky-500 bg-sky-400/30", "border-sky-500/50 bg-sky-400/10"],
};
const SIDE_BADGE = { A: "bg-violet-500/15 text-violet-600 dark:text-violet-300", B: "bg-info-soft text-info" };

const SideBadge = ({ side }: { side?: Side }) => (side ? <b className={cn("grid h-5 w-5 shrink-0 place-items-center rounded-md text-[11px]", SIDE_BADGE[side])}>{side}</b> : null);

/**
 * The full-screen evidence viewer shared by every section (Ask & Reason, Extract, Compare, Verify, Insights, Search …).
 * It opens on one of `items`, jumps to that page and draws a box for every highlight the items have on the page being shown.
 * Boxes are real source coordinates from the backend; with none, the page is shown with a note instead of a guessed highlight.
 */
export function EvidenceViewer({ items, index, onClose }: { items: EvidenceItem[]; index: number; onClose: () => void }) {
  const [active, setActive] = useState(Math.min(index, items.length - 1));
  const [doc, setDoc] = useState(items[active].doc_id);
  const [page, setPage] = useState(items[active].page);
  const [zoom, setZoom] = useState(1);
  const [rail, setRail] = useState<"evidence" | "pages" | null>(items.length > 1 ? "evidence" : null);
  const [showMarks, setShowMarks] = useState(true);
  const [totals, setTotals] = useState<Record<string, number>>({});
  const [dims, setDims] = useState<{ key: string; width: number; height: number } | null>(null);
  const [loaded, setLoaded] = useState("");
  const stage = useRef<HTMLElement>(null);
  const cur = items[active];
  const key = `${doc}:${page}`;
  const names = useMemo(() => Object.fromEntries(items.map((i) => [i.doc_id, i.doc_name])), [items]);
  const total = totals[doc] || 0;
  const multiDoc = Object.keys(names).length > 1;

  const select = useCallback((i: number) => { setActive(i); setDoc(items[i].doc_id); setPage(items[i].page); }, [items]);
  useEffect(() => { select(Math.min(index, items.length - 1)); }, [items, index, select]);
  useEffect(() => {
    if (totals[doc] === undefined) api<DocMeta>(`/documents/${doc}`).then((m) => setTotals((t) => ({ ...t, [doc]: m.num_pages }))).catch(() => setTotals((t) => ({ ...t, [doc]: 0 })));
  }, [doc, totals]);
  useEffect(() => {
    let live = true;
    api<{ width: number; height: number }>(`/documents/${doc}/pages/${page}`).then((p) => { if (live) setDims({ key, width: p.width, height: p.height }); }).catch(() => {});
    return () => { live = false; };
  }, [doc, page, key]);

  const go = useCallback((p: number) => setPage((c) => Math.min(total || Infinity, Math.max(1, Number.isFinite(p) ? p : c))), [total]);
  const zoomBy = useCallback((d: number) => setZoom((z) => Math.min(MAX, Math.max(MIN, Math.round((z + d) * 100) / 100))), []);
  useEffect(() => {
    const el = stage.current;
    const wheel = (e: WheelEvent) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoomBy(e.deltaY < 0 ? 0.15 : -0.15); } };
    const keys = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest?.("input,textarea,select")) return;
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight" || e.key === "PageDown") go(page + 1);
      else if (e.key === "ArrowLeft" || e.key === "PageUp") go(page - 1);
      else if (e.key === "+" || e.key === "=") zoomBy(0.25);
      else if (e.key === "-") zoomBy(-0.25);
      else if (e.key === "0") setZoom(1);
    };
    el?.addEventListener("wheel", wheel, { passive: false });
    window.addEventListener("keydown", keys);
    return () => { el?.removeEventListener("wheel", wheel); window.removeEventListener("keydown", keys); };
  }, [go, onClose, page, zoomBy]);

  // every highlight of every item that sits on the page being shown
  const marks = useMemo(() => items.flatMap((it, i) => (it.doc_id === doc && it.page === page ? it.boxes.map((b, j) => ({ i, j, b, side: it.side })) : [])), [items, doc, page]);
  const sized = dims?.key === key ? dims : null;
  const ready = loaded === key && !!sized;
  useEffect(() => { // bring the highlighted text into view once the page has loaded
    if (ready) stage.current?.querySelector<HTMLElement>('[data-active="true"]')?.scrollIntoView?.({ block: "center", inline: "center", behavior: "smooth" });
  }, [ready, active, zoom, showMarks]);
  useEffect(() => { if (!marks.length) stage.current?.scrollTo?.({ top: 0, left: 0 }); }, [key, marks.length]);

  const missing = cur.doc_id === doc && cur.page === page && !cur.boxes.length;
  const Thumbs = rail === "pages" && (
    <div className="space-y-3 p-3">{Array.from({ length: total }, (_, i) => i + 1).map((n) => (
      <button key={n} onClick={() => setPage(n)} aria-label={`Page ${n}`} aria-current={n === page ? "page" : undefined}
        className={cn("block w-full overflow-hidden rounded-lg border-2 text-center transition-colors", n === page ? "border-primary" : "border-transparent hover:border-primary/40")}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img loading="lazy" src={`/api/documents/${doc}/pages/${n}/image`} alt="" className="w-full bg-white" /><span className="block py-0.5 text-xs font-semibold text-muted-foreground">{n}</span>
      </button>))}</div>
  );

  return (
    <div role="dialog" aria-modal="true" aria-label="Evidence viewer" className="fixed inset-0 z-50 flex animate-in fade-in flex-col bg-background">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b bg-card px-4 py-2.5">
        <div className="flex min-w-0 flex-1 basis-60 items-center gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary"><ScanSearch className="h-[18px] w-[18px]" /></span>
          <div className="min-w-0">
            <div className="flex items-center gap-2"><SideBadge side={items.find((i) => i.doc_id === doc)?.side} /><b className="block truncate text-sm" title={names[doc]}>{names[doc]}</b></div>
            <small className="text-xs text-muted-foreground">Page {page}{total ? ` of ${total}` : ""}{items.length > 1 ? ` · Evidence ${active + 1} of ${items.length}` : ""}</small>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          {items.length > 1 && (
            <div className="flex items-center gap-1" role="group" aria-label="Evidence navigation">
              <Button variant="ghost" size="icon" onClick={() => select((active - 1 + items.length) % items.length)} aria-label="Previous evidence"><ChevronLeft /></Button>
              <span className="min-w-[3.5rem] text-center text-xs font-bold">{active + 1} / {items.length}</span>
              <Button variant="ghost" size="icon" onClick={() => select((active + 1) % items.length)} aria-label="Next evidence"><ChevronRight /></Button>
            </div>
          )}
          <div className="flex items-center gap-1" role="group" aria-label="Page navigation">
            <Button variant="ghost" size="icon" onClick={() => go(page - 1)} disabled={page <= 1} aria-label="Previous page"><ChevronLeft /></Button>
            <input aria-label="Page number" value={page} inputMode="numeric" onChange={(e) => { const n = parseInt(e.target.value.replace(/\D/g, ""), 10); if (n) go(n); }} className="h-8 w-12 rounded-md border bg-background text-center text-sm font-semibold" />
            <span className="text-sm text-muted-foreground">/ {total || "–"}</span>
            <Button variant="ghost" size="icon" onClick={() => go(page + 1)} disabled={!!total && page >= total} aria-label="Next page"><ChevronRight /></Button>
          </div>
          <div className="flex items-center gap-1" role="group" aria-label="Zoom">
            <Button variant="ghost" size="icon" onClick={() => zoomBy(-0.25)} disabled={zoom <= MIN} aria-label="Zoom out"><Minus /></Button>
            <button className="w-12 text-center text-xs font-bold" onClick={() => setZoom(1)} aria-label="Reset zoom">{Math.round(zoom * 100)}%</button>
            <Button variant="ghost" size="icon" onClick={() => zoomBy(0.25)} disabled={zoom >= MAX} aria-label="Zoom in"><Plus /></Button>
          </div>
          <Button variant={showMarks ? "soft" : "ghost"} size="sm" onClick={() => setShowMarks(!showMarks)} aria-pressed={showMarks}><Highlighter />Highlights</Button>
          <Button variant={rail === "pages" ? "soft" : "ghost"} size="sm" onClick={() => setRail(rail === "pages" ? (items.length > 1 ? "evidence" : null) : "pages")} aria-pressed={rail === "pages"}><LayoutGrid />Pages</Button>
        </div>
        <Button variant="secondary" size="sm" onClick={onClose} autoFocus aria-label="Close viewer"><X />Close</Button>
      </header>

      <div className="flex min-h-0 flex-1">
        {rail && (
          <nav className="hidden w-72 shrink-0 overflow-y-auto border-r bg-card md:block" aria-label={rail === "pages" ? "Pages" : "Evidence"}>
            {rail === "pages" ? Thumbs : (
              <ul className="space-y-2 p-3">{items.map((it, i) => (
                <li key={i}>
                  <button onClick={() => select(i)} aria-current={i === active ? "true" : undefined}
                    className={cn("w-full rounded-xl border p-3 text-left transition-colors", i === active ? "border-primary bg-primary-soft/60" : "hover:border-primary/40")}>
                    <span className="mb-1 flex items-center gap-2 text-xs font-bold"><SideBadge side={it.side} /><FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" /><span className="truncate">{multiDoc || it.side ? it.doc_name : "Evidence"}</span><em className="ml-auto shrink-0 not-italic text-muted-foreground">p.{it.page}</em></span>
                    {it.quote && <span className="line-clamp-3 block text-[13px] leading-snug text-muted-foreground">“{it.quote}”</span>}
                    <small className="mt-1 block text-[11px] font-semibold text-primary">{it.boxes.length ? `${it.boxes.length} highlighted region${it.boxes.length === 1 ? "" : "s"}` : "Page only — exact location unavailable"}</small>
                  </button>
                </li>))}
              </ul>
            )}
          </nav>
        )}
        <main ref={stage} className="relative min-w-0 flex-1 overflow-auto bg-muted/50 p-4 md:p-6">
          {missing && (
            <div role="status" className="sticky top-0 z-10 mx-auto mb-3 max-w-2xl rounded-2xl border bg-card px-4 py-3 text-sm shadow-card">
              <p className="flex items-center gap-2 text-xs font-bold text-muted-foreground"><Info className="h-3.5 w-3.5 shrink-0 text-primary" />Exact location unavailable — nothing is highlighted on the page</p>
              {cur.quote && <blockquote className="mt-1.5 line-clamp-5 border-l-2 border-primary/50 pl-3 text-[13px] leading-snug text-foreground/90">{cur.quote}</blockquote>}
            </div>
          )}
          <div className="relative mx-auto" style={{ width: `min(${zoom * 100}%, ${zoom * 1100}px)` }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img key={key} src={`/api/documents/${doc}/pages/${page}/image`} alt={`Page ${page} of ${names[doc]}`} draggable={false} onLoad={() => setLoaded(key)} className="block w-full rounded-md bg-white shadow-card" />
            {showMarks && sized && marks.map(({ i, j, b, side }) => {
              const st = boxStyle(b, sized);
              return st && <div key={`${i}-${j}`} data-testid="evidence-box" data-active={i === active} style={st}
                className={cn("pointer-events-none absolute rounded-[3px] border-2 mix-blend-multiply transition-opacity dark:mix-blend-normal", MARK[side ?? "none"][i === active ? 0 : 1], i === active && "shadow-[0_0_0_3px_hsl(var(--primary)/.18)]")} />;
            })}
          </div>
        </main>
      </div>
    </div>
  );
}
