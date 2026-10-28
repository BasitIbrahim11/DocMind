"use client";
import { useEffect, useState } from "react";
import { api, Icon } from "./ui";

export default function Viewer({ view, onClose }) {
  const [info, setInfo] = useState(null);
  const [page, setPage] = useState(view.page);
  const [total, setTotal] = useState(null);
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
      <div className="drawer-body">
        <div className="pageimg">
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
        <button className="btn ghost" disabled={total ? page >= total : false} onClick={() => setPage(page + 1)}>Next</button>
      </footer>
    </aside>
  );
}
