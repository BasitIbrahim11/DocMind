"use client";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight, LayoutGrid, Minus, Plus } from "lucide-react";
import { Logo } from "@/components/shared/brand";
import { Spinner } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import type { DocMeta } from "@/lib/types";
import { cn } from "@/lib/utils";

const MIN = 0.25, MAX = 4;

function ViewerPage() {
  const params = useSearchParams();
  const docId = params.get("doc") || "";
  const startPage = Math.max(1, parseInt(params.get("page") || "1", 10) || 1);
  const bbox = (params.get("bbox") || "").split(",").map(Number);
  const box = bbox.length === 4 && bbox.every(Number.isFinite) ? bbox : null;

  const [meta, setMeta] = useState<DocMeta | null>(null);
  const [error, setError] = useState("");
  const [page, setPage] = useState(startPage);
  const [info, setInfo] = useState<{ width: number; height: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [thumbs, setThumbs] = useState(true);
  const stage = useRef<HTMLElement>(null);

  useEffect(() => {
    api<DocMeta>(`/documents/${docId}`).then((m) => { setMeta(m); document.title = `${m.name} · DocMind`; })
      .catch((e: Error) => setError(/not signed in/i.test(e.message) ? "signin" : "Document not found."));
  }, [docId]);
  const total = meta?.num_pages || 0;
  useEffect(() => { setInfo(null); if (meta) api<{ width: number; height: number }>(`/documents/${docId}/pages/${page}`).then(setInfo).catch(() => {}); }, [docId, page, meta]);
  useEffect(() => { stage.current?.scrollTo({ top: 0, left: 0 }); }, [page]);

  const go = useCallback((p: number | ((c: number) => number)) => setPage((c) => Math.min(Math.max(1, total || 1), Math.max(1, typeof p === "function" ? p(c) : p))), [total]);
  const zoomBy = useCallback((d: number) => setZoom((z) => Math.min(MAX, Math.max(MIN, Math.round((z + d) * 100) / 100))), []);
  useEffect(() => {
    const el = stage.current;
    const wheel = (e: WheelEvent) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoomBy(e.deltaY < 0 ? 0.15 : -0.15); } };
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest?.("input,select,textarea")) return;
      if (e.key === "ArrowRight" || e.key === "PageDown") go((c) => c + 1);
      else if (e.key === "ArrowLeft" || e.key === "PageUp") go((c) => c - 1);
      else if (e.key === "+" || e.key === "=") zoomBy(0.25);
      else if (e.key === "-") zoomBy(-0.25);
      else if (e.key === "0") setZoom(1);
    };
    el?.addEventListener("wheel", wheel, { passive: false });
    window.addEventListener("keydown", key);
    return () => { el?.removeEventListener("wheel", wheel); window.removeEventListener("keydown", key); };
  }, [go, zoomBy, meta]);

  if (error === "signin") return <div className="grid min-h-screen place-items-center p-6 text-center"><div className="space-y-3"><h2 className="text-xl font-bold">Please sign in</h2><p className="text-muted-foreground">Your session has ended. Sign in to DocMind, then open the document again.</p><Button asChild><Link href="/login">Go to sign in</Link></Button></div></div>;
  if (error) return <div className="grid min-h-screen place-items-center"><div className="space-y-3 text-center"><h2 className="text-xl font-bold">{error}</h2><Link className="font-semibold text-primary hover:underline" href="/dashboard">Back to DocMind</Link></div></div>;
  if (!meta) return <div className="grid min-h-screen place-items-center"><Spinner label="Opening document…" /></div>;

  const hl = box && info && page === startPage;
  return (
    <div className="flex h-screen flex-col bg-muted/60">
      <header className="flex flex-wrap items-center gap-3 border-b bg-card px-4 py-2.5">
        <Link href="/dashboard" className="flex items-center gap-2" title="Back to DocMind"><ChevronLeft className="h-4 w-4 text-muted-foreground" /><Logo className="h-8 w-8 text-sm" /></Link>
        <div className="min-w-0 flex-1"><b className="block truncate text-sm" title={meta.name}>{meta.name}</b><small className="text-xs text-muted-foreground">Page {page} of {total}</small></div>
        <div className="flex items-center gap-1" role="group" aria-label="Page navigation">
          <Button variant="ghost" size="icon" onClick={() => go(page - 1)} disabled={page <= 1} aria-label="Previous page"><ChevronLeft /></Button>
          <input aria-label="Page number" value={page} inputMode="numeric" onChange={(e) => { const n = parseInt(e.target.value.replace(/\D/g, ""), 10); if (n) go(n); }} className="h-8 w-12 rounded-md border bg-background text-center text-sm font-semibold" />
          <span className="text-sm text-muted-foreground">/ {total}</span>
          <Button variant="ghost" size="icon" onClick={() => go(page + 1)} disabled={page >= total} aria-label="Next page"><ChevronRight /></Button>
        </div>
        <div className="flex items-center gap-1" role="group" aria-label="Zoom">
          <Button variant="ghost" size="icon" onClick={() => zoomBy(-0.25)} disabled={zoom <= MIN} aria-label="Zoom out"><Minus /></Button>
          <button className="w-12 text-center text-xs font-bold" onClick={() => setZoom(1)} aria-label="Reset zoom">{Math.round(zoom * 100)}%</button>
          <Button variant="ghost" size="icon" onClick={() => zoomBy(0.25)} disabled={zoom >= MAX} aria-label="Zoom in"><Plus /></Button>
        </div>
        <Button variant={thumbs ? "soft" : "ghost"} size="sm" onClick={() => setThumbs(!thumbs)} aria-pressed={thumbs}><LayoutGrid />Pages</Button>
      </header>
      <div className="flex min-h-0 flex-1">
        {thumbs && (
          <nav className="hidden w-36 shrink-0 space-y-3 overflow-y-auto border-r bg-card p-3 sm:block" aria-label="Pages">
            {Array.from({ length: total }, (_, i) => i + 1).map((n) => (
              <button key={n} onClick={() => setPage(n)} aria-label={`Page ${n}`} aria-current={n === page ? "page" : undefined} className={cn("block w-full overflow-hidden rounded-lg border-2 text-center transition-colors", n === page ? "border-primary" : "border-transparent hover:border-primary/40")}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img loading="lazy" src={`/api/documents/${docId}/pages/${n}/image`} alt="" className="w-full bg-white" /><span className="block py-0.5 text-xs font-semibold text-muted-foreground">{n}</span>
              </button>
            ))}
          </nav>
        )}
        <main ref={stage} className="min-w-0 flex-1 overflow-auto p-5">
          <div className="relative mx-auto" style={{ width: `min(${zoom * 100}%, ${zoom * 1100}px)` }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/api/documents/${docId}/pages/${page}/image`} alt={`Page ${page} of ${meta.name}`} draggable={false} className="block w-full rounded-md bg-white shadow-card" />
            {hl && <div className="pointer-events-none absolute rounded-sm border-2 border-primary bg-primary/15" style={{ left: (box[0] / info.width) * 100 + "%", top: (box[1] / info.height) * 100 + "%", width: ((box[2] - box[0]) / info.width) * 100 + "%", height: ((box[3] - box[1]) / info.height) * 100 + "%" }} />}
          </div>
        </main>
      </div>
    </div>
  );
}

export default function Page() {
  return <Suspense fallback={<div className="grid min-h-screen place-items-center"><Spinner label="Opening document…" /></div>}><ViewerPage /></Suspense>;
}
