"use client";
import { useEffect, useRef, useState } from "react";
import { Donut, MiniBars, PageBars, Spark } from "./Charts";
import { Icon } from "./ui";
import { usePrefs, visibleEvent } from "./prefs";

export const ago = (t) => { // t: ISO string or unix seconds
  const ms = typeof t === "number" ? t * 1000 : new Date(t).getTime();
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return "just now";
  const [n, u] = s < 3600 ? [Math.floor(s / 60), "min"] : s < 86400 ? [Math.floor(s / 3600), "hour"] : [Math.floor(s / 86400), "day"];
  return n + " " + u + (u !== "min" && n !== 1 ? "s" : "") + " ago";
};
const fmtBytes = (b) => (b >= 1073741824 ? (b / 1073741824).toFixed(1) + " GB" : b >= 1048576 ? (b / 1048576).toFixed(1) + " MB" : Math.max(0, Math.round(b / 1024)) + " KB");
// "Open links/citations in new tab" (Settings): off keeps DocMind open and shows the page in the in-app viewer
let appViewer = null, newTab = false;
export const configureViewer = (open, inNewTab) => { appViewer = open; newTab = inNewTab; };
export const viewDoc = (id, page = 1, name = "") => {
  if (!newTab && appViewer) return appViewer({ doc_id: id, doc_name: name, page });
  window.open(`/viewer?doc=${encodeURIComponent(id)}&page=${page}`, "_blank", "noopener");
};
export const kindOf = (name) => {
  const e = (name.split(".").pop() || "").toLowerCase();
  return e === "pdf" ? "PDF" : e === "tif" || e === "tiff" ? "TIFF" : ["png", "jpg", "jpeg", "bmp", "webp"].includes(e) ? "Image" : "Other";
};
const KIND = { PDF: ["#ef4444", "pdf", "PDF"], Image: ["#22a06b", "img", ""], TIFF: ["#8b5cf6", "tiff", "TIFF"], Other: ["#8b93ad", "file", ""] };

export function FileIcon({ name }) {
  const [c, , t] = KIND[kindOf(name)];
  return <span className="fi" style={{ background: c + "1f", color: c }}>{t ? <b>{t}</b> : <Icon name={kindOf(name) === "Image" ? "image" : "file"} size={18} />}</span>;
}

const EVENT = { // kind -> [icon, tint]
  security: ["shield", "#d9455b"], indexed: ["file", "#22a06b"], summary: ["insights", "#7c5cf0"], tables: ["table", "#3b82f6"], figures: ["image", "#f0752e"],
  ask: ["chat", "#3b82f6"], extract: ["list", "#22a06b"], compare: ["compare", "#f0752e"], error: ["x", "#d9455b"],
};

const Kpi = ({ icon, color, label, value, week, art }) => (
  <div className="dk">
    <i className="dk-ic" style={{ background: color }}><Icon name={icon} size={24} /></i>
    <div className="dk-b">
      <span>{label}</span><b>{value}</b>
      <em className={week ? "up" : ""}>{week ? <Icon name="up" size={13} /> : null}{week ? `+${week} this week` : "No change this week"}</em>
    </div>
    <div className="dk-art">{art}</div>
  </div>
);

export function StatusCell({ d }) {
  if (d.status === "uploading") return d.error ? <span className="pill bad">Failed</span> : (
    <div className="st"><div className="prog"><i style={{ width: d.pct * 100 + "%" }} /></div><small>Uploading {Math.round(d.pct * 100)}%</small></div>);
  if (d.status === "processing") return <div className="st"><div className="prog"><i style={{ width: d.progress * 100 + "%" }} /></div><small>{d.stage || "Processing"}</small></div>;
  if (d.status === "error") return <span title={d.error}><span className="pill bad">Error</span></span>;
  return <span className="pill ok" title={d.enriching ? d.stage : undefined}>Ready</span>;
}

export function RowMenu({ d, onOpen, onDelete }) {
  const [open, setOpen] = useState(false);
  const ref = useRef();
  useEffect(() => {
    if (!open) return;
    const h = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [open]);
  return (
    <span className="menu-wrap" ref={ref}>
      <button className="ib" aria-label="More actions" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="dots" size={18} /></button>
      {open && (
        <div className="pop" role="menu">
          {d.status === "ready" && <button role="menuitem" onClick={() => { setOpen(false); onOpen("insights"); }}><Icon name="insights" size={15} />Open insights</button>}
          {d.status === "ready" && <button role="menuitem" onClick={() => { setOpen(false); onOpen("extract"); }}><Icon name="list" size={15} />Extract data</button>}
          <button role="menuitem" className="danger" onClick={() => { setOpen(false); onDelete(); }}><Icon name="trash" size={15} />Delete</button>
        </div>
      )}
    </span>
  );
}

function Library({ docs, pending, sel, toggle, remove, upload, go, only, maxMb }) {
  const ref = useRef();
  const [over, setOver] = useState(false);
  const { prefs, setPrefs } = usePrefs();
  const view = prefs.doc_view; // the default document view from Settings; changing it here updates the setting
  const setV = (v) => setPrefs({ doc_view: v });
  const rows = [
    ...pending.map((p) => ({ id: p.tmp, name: p.name, status: "uploading", pct: p.pct, error: p.error, size: p.size })),
    ...docs,
  ];
  const ready = docs.filter((d) => d.status === "ready");
  const allOn = ready.length > 0 && ready.every((d) => sel.includes(d.id));
  const confirmDelete = (d) => { if (window.confirm(`Delete "${d.name}"? This cannot be undone.`)) remove(d.id); };
  const act = (d, view_) => { only(d.id); go(view_); };
  const actions = (d) => d.status === "uploading" ? null : (
    <div className="acts">
      {d.status === "ready" && <button className="ib" title="View document" aria-label="View document" onClick={() => viewDoc(d.id, 1, d.name)}><Icon name="eye" size={18} /></button>}
      {d.status === "ready" && <button className="ib" title="Ask about this document" aria-label="Ask about this document" onClick={() => act(d, "ask")}><Icon name="chat" size={18} /></button>}
      <RowMenu d={d} onOpen={(v) => act(d, v)} onDelete={() => confirmDelete(d)} />
    </div>
  );
  return (
    <section className="dcard dlib">
      <header className="dlib-h">
        <i className="dlib-ic"><Icon name="file" size={22} /></i>
        <div><h2>Document library</h2><p>Manage, view and analyse your documents. Supported: PDF, PNG, JPG, TIFF (scanned)</p></div>
        <div className="dlib-r">
          <div className="seg2" role="group" aria-label="Library view">
            <button className={view === "grid" ? "on" : ""} aria-label="Grid view" aria-pressed={view === "grid"} onClick={() => setV("grid")}><Icon name="grid" size={16} /></button>
            <button className={view === "list" ? "on" : ""} aria-label="List view" aria-pressed={view === "list"} onClick={() => setV("list")}><Icon name="list" size={16} /></button>
          </div>
          <label className="dbtn"><Icon name="plus" size={16} />Upload
            <input type="file" hidden multiple accept=".pdf,.png,.jpg,.jpeg,.bmp,.tif,.tiff,.webp,.xps,.epub"
              onChange={(e) => { upload([...e.target.files]); e.target.value = ""; }} /></label>
        </div>
      </header>

      <div className={"ddrop" + (over ? " over" : "")} onClick={() => ref.current.click()} role="button" tabIndex={0}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && ref.current.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); upload([...e.dataTransfer.files]); }}>
        <p><Icon name="upload" size={20} /><b>Drop files here</b> or <u>click to browse</u></p>
        <small>PDF, PNG, JPG, TIFF — scanned pages supported{maxMb ? ` (Max ${maxMb} MB per file)` : ""}</small>
        <input ref={ref} type="file" hidden multiple accept=".pdf,.png,.jpg,.jpeg,.bmp,.tif,.tiff,.webp,.xps,.epub"
          onChange={(e) => { upload([...e.target.files]); e.target.value = ""; }} />
      </div>

      {rows.length === 0 ? (
        <div className="dempty"><i><Icon name="file" size={26} /></i><b>No documents yet</b><p>Upload once — every tool (Ask, Visual, Extract, Compare) uses your library.</p></div>
      ) : view === "list" ? (
        <div className="dtbl-wrap">
          <table className="dtbl">
            <thead><tr>
              <th className="c-chk"><input type="checkbox" aria-label="Use all documents" checked={allOn} disabled={!ready.length}
                onChange={() => ready.forEach((d) => (allOn ? sel.includes(d.id) && toggle(d.id) : !sel.includes(d.id) && toggle(d.id)))} /></th>
              <th>Name</th><th>Type</th><th className="n">Pages</th><th className="n">Tables</th><th className="n">Figures</th><th>Status</th><th className="a">Actions</th>
            </tr></thead>
            <tbody>
              {rows.map((d) => {
                const k = kindOf(d.name), st = d.stats || {};
                return (
                  <tr key={d.id} className={sel.includes(d.id) ? "on" : ""}>
                    <td className="c-chk"><input type="checkbox" aria-label={`Use ${d.name}`} checked={sel.includes(d.id)} disabled={d.status !== "ready"} onChange={() => toggle(d.id)} /></td>
                    <td><div className="nm"><FileIcon name={d.name} /><div><b title={d.name}>{d.name}</b>
                      <small>{d.error && d.status !== "ready" && d.status !== "uploading" ? <span className="warn">{d.error}</span> : d.created ? "Added " + ago(d.created) : "Uploading…"}</small></div></div></td>
                    <td><span className={"tp " + k.toLowerCase()}>{k === "Other" ? "File" : k}</span></td>
                    <td className="n">{d.num_pages || "–"}</td><td className="n">{st.tables ?? "–"}</td><td className="n">{st.figures ?? "–"}</td>
                    <td><StatusCell d={d} /></td>
                    <td className="a">{actions(d)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="dgrid">
          {rows.map((d) => (
            <div key={d.id} className={"gcard" + (sel.includes(d.id) ? " on" : "")}>
              <label className="gchk"><input type="checkbox" aria-label={`Use ${d.name}`} checked={sel.includes(d.id)} disabled={d.status !== "ready"} onChange={() => toggle(d.id)} /></label>
              <FileIcon name={d.name} />
              <b title={d.name}>{d.name}</b>
              <small>{d.num_pages ? `${d.num_pages} pages · ` : ""}{d.created ? ago(d.created) : "Uploading…"}</small>
              <StatusCell d={d} />
              {actions(d)}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export default function Dashboard({ docs, pending, sel, toggle, remove, upload, go, only, dash, maxMb }) {
  const lib = <Library docs={docs} pending={pending} sel={sel} toggle={toggle} remove={remove} upload={upload} go={go} only={only}
    maxMb={maxMb} />;

  const t = dash?.total || { documents: docs.length, pages: 0, tables: 0, figures: 0 };
  const w = dash?.week || { documents: 0, pages: 0, tables: 0, figures: 0 };
  const s = dash?.series || { documents: [], pages: Array(14).fill(0), tables: Array(14).fill(0), figures: Array(14).fill(0) };
  const types = dash?.types || { PDF: 0, Images: 0, TIFF: 0, Others: 0 };
  const typeTotal = Object.values(types).reduce((a, b) => a + b, 0);
  const TCOL = { PDF: "#ef4444", Images: "#3b82f6", TIFF: "#8b5cf6", Others: "#c3c8d8" };
  const n = (v) => Number(v) || 0; // tolerate a missing field instead of showing NaN
  const content = { pages: n(dash?.content?.pages), tables: n(dash?.content?.tables), figures: n(dash?.content?.figures) };
  const cTotal = content.pages + content.tables + content.figures;
  const pct = (v, tot) => (tot ? Math.round((v / tot) * 100) : 0);
  const [allEvents, setAllEvents] = useState(false);
  const { prefs } = usePrefs();
  const shown = (dash?.events || []).filter((e) => visibleEvent(e, prefs));
  const events = shown.slice(0, allEvents ? 15 : 5);
  return (
    <div className="dash">
      <div className="dkpis">
        <Kpi icon="file" color="#2f7bf5" label="Total Documents" value={t.documents} week={w.documents} art={<span className="dk-doc"><Icon name="file" size={46} /></span>} />
        <Kpi icon="file" color="#8b5cf6" label="Pages Indexed" value={t.pages} week={w.pages} art={<Spark data={s.pages} color="#8b5cf6" w={104} />} />
        <Kpi icon="table" color="#22a06b" label="Tables Found" value={t.tables} week={w.tables} art={<MiniBars data={s.tables} color="#22a06b" w={92} />} />
        <Kpi icon="image" color="#f0752e" label="Charts & Figures" value={t.figures} week={w.figures} art={<Spark data={s.figures} color="#f0752e" w={104} />} />
      </div>

      <div className="dmain">
        <div className="dleft">
          {lib}
          <div className="dcharts">
            <section className="dcard dch">
              <h3>Document types</h3>
              <div className="dch-body">
                <Donut parts={Object.entries(types).map(([label, value]) => ({ label, value, color: TCOL[label] }))} center={typeTotal} caption="Documents" />
                <ul className="leg">{Object.entries(types).map(([k, v]) => <li key={k}><i style={{ background: TCOL[k] }} />{k}<span>{v} ({pct(v, typeTotal)}%)</span></li>)}</ul>
              </div>
            </section>
            <section className="dcard dch">
              <h3>Page distribution</h3>
              <PageBars buckets={dash?.page_buckets || ["1-5", "6-10", "11-15", "16-20", "21-25"].map((label) => ({ label, count: 0 }))} />
            </section>
            <section className="dcard dch">
              <h3>Content analysis</h3>
              <div className="dch-body">
                <Donut parts={[{ label: "Pages", value: content.pages, color: "#3b82f6" }, { label: "Tables", value: content.tables, color: "#22a06b" }, { label: "Figures", value: content.figures, color: "#f0752e" }]}
                  center={cTotal} caption="Total items" />
                <ul className="leg">{[["Pages", content.pages, "#3b82f6"], ["Tables", content.tables, "#22a06b"], ["Figures", content.figures, "#f0752e"]].map(([k, v, c]) =>
                  <li key={k}><i style={{ background: c }} />{k}<span>{v} ({pct(v, cTotal)}%)</span></li>)}</ul>
              </div>
            </section>
          </div>
        </div>

        <div className="dright">
          {prefs.show_activity && <section className="dcard dact">
            <header><h2>Recent activity</h2>
              {shown.length > 5 && <button className="vall" onClick={() => setAllEvents(!allEvents)}>{allEvents ? "Show less" : "View all"} <Icon name="arrow" size={14} /></button>}</header>
            {events.length === 0 ? <p className="muted">Nothing yet — uploads and questions will appear here.</p> : (
              <ul className="feed2">
                {events.map((e) => {
                  const [ic, col] = EVENT[e.kind] || EVENT.indexed;
                  return (
                    <li key={e.id}>
                      <i style={{ background: col + "1f", color: col }}><Icon name={ic} size={17} /></i>
                      <div><b>{e.title}</b><small>{e.detail}</small></div>
                      <time>{ago(e.ts)}</time>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>}
          <section className="dcard dqa">
            <h2>Quick actions</h2>
            <div className="qgrid">
              {[["insights", "Document insights", "Summary, findings, risks, metrics", "insights", "#7c5cf0"], ["ask", "Ask & reason", "Answers from your documents", "chat", "#3b82f6"],
                ["visuals", "Visual intelligence", "Understand charts and figures", "chart", "#22a06b"], ["compare", "Compare documents", "Differences and comparison Q&A", "compare", "#f0752e"]].map(([k, ti, su, ic, c]) => (
                <button key={k} className="qa" style={{ "--qc": c }} onClick={() => go(k)}>
                  <i><Icon name={ic} size={22} /></i><span className="qa-ar"><Icon name="corner" size={14} /></span>
                  <b>{ti}</b><small>{su}</small>
                </button>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
