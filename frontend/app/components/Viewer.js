"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, Icon } from "./ui";

export default function Viewer({ view, onClose }) {
  const [info, setInfo] = useState(null);
  const [page, setPage] = useState(view.page);
  const [total, setTotal] = useState(null);
  const [zoom, setZoom] = useState(1);
  const body = useRef();
  const clamp = (z) => Math.min(4, Math.max(0.5, Math.round(z * 100) / 100));
  const zoomBy = useCallback((d) => setZoom((z) => clamp(z + d)), []);
  useEffect(() => { // Ctrl/⌘ + wheel zooms the page, +/-/0 keys work while the viewer is open
    const el = body.current;
    const wheel = (e) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoomBy(e.deltaY < 0 ? 0.15 : -0.15); } };
    const key = (e) => {
      if (e.target.closest?.("input,textarea,select")) return;
      if (e.key === "+" || e.key === "=") zoomBy(0.25); else if (e.key === "-") zoomBy(-0.25); else if (e.key === "0") setZoom(1);
    };
    el?.addEventListener("wheel", wheel, { passive: false });
    window.addEventListener("keydown", key);
    return () => { el?.removeEventListener("wheel", wheel); window.removeEventListener("keydown", key); };
  }, [zoomBy]);
  useEffect(() => { setPage(view.page); }, [view]);
  useEffect(() => {
    api(`/documents/${view.doc_id}`).then((m) => setTotal(m.num_pages)).catch(() => setTotal(null));
  }, [view.doc_id]);
  useEffect(() => {
    setInfo(null);
    api(`/documents/${view.doc_id}/pages/${page}`).then(setInfo).catch(() => {});
  }, [view.doc_id, page]);
  const b = page === view.page ? view.bbox : null;
  return (
    <aside className="drawer">
      <header>
        <div><b>{view.doc_name || view.name}</b><small>Page {page}{total ? ` of ${total}` : ""}</small></div>
        <button className="icon-btn" onClick={onClose}><Icon name="x" /></button>
      </header>
      <div className="drawer-body" ref={body}>
        <div className="pageimg" style={{ width: zoom * 100 + "%" }}>
          <img src={`/api/documents/${view.doc_id}/pages/${page}/image`} alt={`page ${page}`} />
          {b && info && (
            <div className="hl" style={{
              left: (b[0] / info.width) * 100 + "%", top: (b[1] / info.height) * 100 + "%",
              width: ((b[2] - b[0]) / info.width) * 100 + "%", height: ((b[3] - b[1]) / info.height) * 100 + "%",
            }} />
          )}
        </div>
      </div>
      <footer>
        <button className="btn ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
        <div className="zoom" role="group" aria-label="Zoom">
          <button className="icon-btn" onClick={() => zoomBy(-0.25)} disabled={zoom <= 0.5} aria-label="Zoom out" title="Zoom out (-)"><Icon name="minus" size={16} /></button>
          <button className="zv" onClick={() => setZoom(1)} title="Reset zoom (0)" aria-label="Reset zoom">{Math.round(zoom * 100)}%</button>
          <button className="icon-btn" onClick={() => zoomBy(0.25)} disabled={zoom >= 4} aria-label="Zoom in" title="Zoom in (+)"><Icon name="plus" size={16} /></button>
        </div>
        <button className="btn ghost" disabled={total ? page >= total : false} onClick={() => setPage(page + 1)}>Next</button>
      </footer>
    </aside>
  );
}
