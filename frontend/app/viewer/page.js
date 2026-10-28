"use client";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { api, Icon, Spinner } from "../components/ui";

const MIN = 0.25, MAX = 4;

function ViewerPage() {
  const params = useSearchParams();
  const docId = params.get("doc") || "";
  const startPage = Math.max(1, parseInt(params.get("page") || "1", 10) || 1);
  const bbox = (params.get("bbox") || "").split(",").map(Number);
  const box = bbox.length === 4 && bbox.every(Number.isFinite) ? bbox : null;

  const [meta, setMeta] = useState(null);
  const [error, setError] = useState("");
  const [page, setPage] = useState(startPage);
  const [info, setInfo] = useState(null);
  const [zoom, setZoom] = useState(1);
  const [thumbs, setThumbs] = useState(true);
  const stage = useRef();

  useEffect(() => {
    api(`/documents/${docId}`).then((m) => { setMeta(m); document.title = `${m.name} · DocMind`; })
      .catch((e) => setError(/not signed in/i.test(e.message) ? "signin" : "Document not found."));
  }, [docId]);
  const total = meta?.num_pages || 0;
  useEffect(() => { setInfo(null); if (meta) api(`/documents/${docId}/pages/${page}`).then(setInfo).catch(() => {}); }, [docId, page, meta]);
  useEffect(() => { stage.current?.scrollTo({ top: 0, left: 0 }); }, [page]);

  const go = useCallback((p) => setPage((c) => Math.min(Math.max(1, total || 1), Math.max(1, typeof p === "function" ? p(c) : p))), [total]);
  const zoomBy = useCallback((d) => setZoom((z) => Math.min(MAX, Math.max(MIN, Math.round((z + d) * 100) / 100))), []);
  useEffect(() => {
    const el = stage.current;
    const wheel = (e) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoomBy(e.deltaY < 0 ? 0.15 : -0.15); } };
    const key = (e) => {
      if (e.target.closest?.("input,select,textarea")) return;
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

  if (error === "signin") return (
    <div className="vw-msg"><h2>Please sign in</h2><p>Your session has ended. Sign in to DocMind, then open the document again.</p><a className="ax-btn" href="/">Go to sign in</a></div>
  );
  if (error) return <div className="vw-msg"><h2>{error}</h2><a className="ax-lnk" href="/">Back to DocMind</a></div>;
  if (!meta) return <div className="vw-msg"><Spinner label="Opening document…" /></div>;

  const hl = box && info && page === startPage;
  return (
    <div className="vw">
      <header className="vw-top">
        <a className="vw-back" href="/" title="Back to DocMind"><Icon name="back" size={18} /><span className="vw-logo">D</span></a>
        <div className="vw-title"><b title={meta.name}>{meta.name}</b><small>Page {page} of {total}</small></div>
        <div className="vw-nav" role="group" aria-label="Page navigation">
          <button className="icon-btn" onClick={() => go(page - 1)} disabled={page <= 1} aria-label="Previous page" title="Previous page (←)"><Icon name="back" size={16} /></button>
          <input aria-label="Page number" value={page} inputMode="numeric"
            onChange={(e) => { const n = parseInt(e.target.value.replace(/\D/g, ""), 10); if (n) go(n); }} />
          <span>/ {total}</span>
          <button className="icon-btn" onClick={() => go(page + 1)} disabled={page >= total} aria-label="Next page" title="Next page (→)"><Icon name="arrow" size={16} /></button>
        </div>
        <div className="vw-zoom" role="group" aria-label="Zoom">
          <button className="icon-btn" onClick={() => zoomBy(-0.25)} disabled={zoom <= MIN} aria-label="Zoom out" title="Zoom out (-)"><Icon name="minus" size={16} /></button>
          <button className="zv" onClick={() => setZoom(1)} aria-label="Reset zoom" title="Fit width (0)">{Math.round(zoom * 100)}%</button>
          <button className="icon-btn" onClick={() => zoomBy(0.25)} disabled={zoom >= MAX} aria-label="Zoom in" title="Zoom in (+)"><Icon name="plus" size={16} /></button>
        </div>
        <button className={"vw-tg" + (thumbs ? " on" : "")} onClick={() => setThumbs(!thumbs)} aria-pressed={thumbs} title="Show or hide page thumbnails"><Icon name="grid" size={16} />Pages</button>
      </header>
      <div className="vw-body">
        {thumbs && (
          <nav className="vw-thumbs" aria-label="Pages">
            {Array.from({ length: total }, (_, i) => i + 1).map((n) => (
              <button key={n} className={n === page ? "on" : ""} onClick={() => setPage(n)} aria-label={`Page ${n}`} aria-current={n === page ? "page" : undefined}>
                <img loading="lazy" src={`/api/documents/${docId}/pages/${n}/image`} alt="" /><span>{n}</span>
              </button>
            ))}
          </nav>
        )}
        <main className="vw-stage" ref={stage}>
          <div className="vw-page" style={{ width: `min(${zoom * 100}%, ${zoom * 1100}px)` }}>
            <img src={`/api/documents/${docId}/pages/${page}/image`} alt={`Page ${page} of ${meta.name}`} draggable="false" />
            {hl && <div className="hl" style={{
              left: (box[0] / info.width) * 100 + "%", top: (box[1] / info.height) * 100 + "%",
              width: ((box[2] - box[0]) / info.width) * 100 + "%", height: ((box[3] - box[1]) / info.height) * 100 + "%" }} />}
          </div>
        </main>
      </div>
    </div>
  );
}

export default function Page() {
  return <Suspense fallback={<div className="vw-msg"><Spinner label="Opening document…" /></div>}><ViewerPage /></Suspense>;
}
