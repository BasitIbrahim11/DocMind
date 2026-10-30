"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ExternalLink, Minus, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import type { DocMeta } from "@/lib/types";
import { useWorkspace, type ViewTarget } from "@/providers/workspace-provider";

interface PageInfo { width: number; height: number }

/** Slide-over page viewer used for citations; highlights the cited region. */
export function ViewerDrawer({ view }: { view: ViewTarget }) {
  const { closeViewer } = useWorkspace();
  const [info, setInfo] = useState<PageInfo | null>(null);
  const [page, setPage] = useState(view.page);
  const [total, setTotal] = useState<number | null>(null);
  const [zoom, setZoom] = useState(1);
  const body = useRef<HTMLDivElement>(null);
  const zoomBy = useCallback((d: number) => setZoom((z) => Math.min(4, Math.max(0.5, Math.round((z + d) * 100) / 100))), []);

  useEffect(() => {
    const el = body.current;
    const wheel = (e: WheelEvent) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoomBy(e.deltaY < 0 ? 0.15 : -0.15); } };
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest?.("input,textarea,select")) return;
      if (e.key === "Escape") closeViewer();
      else if (e.key === "+" || e.key === "=") zoomBy(0.25);
      else if (e.key === "-") zoomBy(-0.25);
      else if (e.key === "0") setZoom(1);
    };
    el?.addEventListener("wheel", wheel, { passive: false });
    window.addEventListener("keydown", key);
    return () => { el?.removeEventListener("wheel", wheel); window.removeEventListener("keydown", key); };
  }, [zoomBy, closeViewer]);
  useEffect(() => { setPage(view.page); }, [view]);
  useEffect(() => { api<DocMeta>(`/documents/${view.doc_id}`).then((m) => setTotal(m.num_pages)).catch(() => setTotal(null)); }, [view.doc_id]);
  useEffect(() => { setInfo(null); api<PageInfo>(`/documents/${view.doc_id}/pages/${page}`).then(setInfo).catch(() => {}); }, [view.doc_id, page]);

  const b = page === view.page ? view.bbox : null;
  return (
    <aside className="fixed inset-y-0 right-0 z-40 flex w-full max-w-[560px] animate-in slide-in-from-right flex-col border-l bg-card shadow-pop" aria-label="Document viewer">
      <header className="flex items-center justify-between gap-3 border-b px-5 py-3.5">
        <div className="min-w-0"><b className="block truncate text-sm">{view.doc_name}</b><small className="text-xs text-muted-foreground">Page {page}{total ? ` of ${total}` : ""}</small></div>
        <div className="flex gap-1">
          <Button variant="ghost" size="icon" asChild><a href={`/viewer?doc=${view.doc_id}&page=${page}`} target="_blank" rel="noopener" aria-label="Open in a new tab"><ExternalLink /></a></Button>
          <Button variant="ghost" size="icon" onClick={closeViewer} aria-label="Close viewer"><X /></Button>
        </div>
      </header>
      <div ref={body} className="flex-1 overflow-auto bg-muted/50 p-4">
        <div className="relative mx-auto" style={{ width: zoom * 100 + "%" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/api/documents/${view.doc_id}/pages/${page}/image`} alt={`Page ${page}`} className="block w-full rounded-md border bg-white shadow-card" draggable={false} />
          {b && info && <div className="pointer-events-none absolute rounded-sm border-2 border-primary bg-primary/15 shadow-[0_0_0_9999px_hsl(0_0%_0%/.08)]" style={{
            left: (b[0] / info.width) * 100 + "%", top: (b[1] / info.height) * 100 + "%", width: ((b[2] - b[0]) / info.width) * 100 + "%", height: ((b[3] - b[1]) / info.height) * 100 + "%" }} />}
        </div>
      </div>
      <footer className="flex items-center justify-between gap-2 border-t px-4 py-3">
        <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft />Previous</Button>
        <div className="flex items-center gap-1" role="group" aria-label="Zoom">
          <Button variant="ghost" size="icon" onClick={() => zoomBy(-0.25)} disabled={zoom <= 0.5} aria-label="Zoom out"><Minus /></Button>
          <button className="w-12 text-center text-xs font-bold" onClick={() => setZoom(1)} aria-label="Reset zoom">{Math.round(zoom * 100)}%</button>
          <Button variant="ghost" size="icon" onClick={() => zoomBy(0.25)} disabled={zoom >= 4} aria-label="Zoom in"><Plus /></Button>
        </div>
        <Button variant="secondary" size="sm" disabled={total ? page >= total : false} onClick={() => setPage(page + 1)}>Next<ChevronRight /></Button>
      </footer>
    </aside>
  );
}
