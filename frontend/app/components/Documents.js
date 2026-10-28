"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { ago, FileIcon, kindOf, RowMenu, StatusCell, viewDoc } from "./Dashboard";
import { fmtSize, Icon } from "./ui";

const SORTS = {
  newest: ["Date added (newest)", (a, b) => new Date(b.created || 0) - new Date(a.created || 0)],
  oldest: ["Date added (oldest)", (a, b) => new Date(a.created || 0) - new Date(b.created || 0)],
  name: ["Name (A–Z)", (a, b) => a.name.localeCompare(b.name)],
  nameDesc: ["Name (Z–A)", (a, b) => b.name.localeCompare(a.name)],
  pages: ["Pages (most first)", (a, b) => (b.num_pages || 0) - (a.num_pages || 0)],
  size: ["Size (largest first)", (a, b) => (b.size || 0) - (a.size || 0)],
};
const STATUSES = [["all", "All statuses"], ["ready", "Ready"], ["processing", "Processing"], ["error", "Failed"]];
const CHIPS = [["all", "All Documents", null], ["PDF", "PDF", "#ef4444"], ["Image", "Images", "#3b82f6"], ["TIFF", "TIFF", "#8b5cf6"], ["Other", "Others", "#8b93ad"]];

const dateParts = (iso) => {
  const d = new Date(iso);
  return [d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }), d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })];
};

function Thumb({ d }) {
  const [bad, setBad] = useState(false);
  if (d.status !== "ready" || bad) return <FileIcon name={d.name} />;
  return <img className="dthumb" loading="lazy" alt="" src={`/api/documents/${d.id}/pages/1/image`} onError={() => setBad(true)} />;
}

export default function Documents({ docs, pending, sel, toggle, remove, upload, go, only }) {
  const ref = useRef();
  const filterRef = useRef();
  const [over, setOver] = useState(false);
  const [view, setView] = useState(() => { try { return localStorage.getItem("docmind.libview") || "list"; } catch { return "list"; } });
  const [q, setQ] = useState("");
  const [type, setType] = useState("all");
  const [status, setStatus] = useState("all");
  const [sort, setSort] = useState("newest");
  const [filterOpen, setFilterOpen] = useState(false);
  const setV = (v) => { setView(v); try { localStorage.setItem("docmind.libview", v); } catch {} };
  useEffect(() => {
    if (!filterOpen) return;
    const h = (e) => { if (!filterRef.current?.contains(e.target)) setFilterOpen(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [filterOpen]);

  const all = useMemo(() => [
    ...pending.map((p) => ({ id: p.tmp, name: p.name, status: "uploading", pct: p.pct, error: p.error, size: p.size })),
    ...docs,
  ], [docs, pending]);
  const counts = useMemo(() => all.reduce((c, d) => ({ ...c, [kindOf(d.name)]: (c[kindOf(d.name)] || 0) + 1 }), { all: all.length }), [all]);
  const rows = useMemo(() => all
    .filter((d) => (type === "all" || kindOf(d.name) === type)
      && (status === "all" || d.status === status || (status === "processing" && d.status === "uploading"))
      && d.name.toLowerCase().includes(q.trim().toLowerCase()))
    .sort(SORTS[sort][1]), [all, type, status, q, sort]);
  const ready = rows.filter((d) => d.status === "ready");
  const allOn = ready.length > 0 && ready.every((d) => sel.includes(d.id));
  const act = (d, v) => { only(d.id); go(v); };
  const confirmDelete = (d) => { if (window.confirm(`Delete "${d.name}"? This cannot be undone.`)) remove(d.id); };
  const filtersOn = status !== "all" || type !== "all" || q;
  const actions = (d) => d.status === "uploading" ? null : (
    <div className="acts">
      {d.status === "ready" && <button className="ib" title="View document" aria-label="View document" onClick={() => viewDoc(d.id)}><Icon name="eye" size={18} /></button>}
      {d.status === "ready" && <button className="ib" title="Ask about this document" aria-label="Ask about this document" onClick={() => act(d, "ask")}><Icon name="chat" size={18} /></button>}
      <RowMenu d={d} onOpen={(v) => act(d, v)} onDelete={() => confirmDelete(d)} />
    </div>
  );
  const pick = (files) => upload([...files]);

  return (
    <section className="dcard dlib dpage">
      <header className="dlib-h">
        <i className="dlib-ic"><Icon name="file" size={22} /></i>
        <div><h2>Document Library</h2><p>Upload, manage and analyse your documents. Supported: PDF, PNG, JPG, TIFF (scanned pages).</p></div>
        <div className="dlib-r dpage-r">
          <div className="seg2" role="group" aria-label="Library view">
            <button className={view === "list" ? "on" : ""} aria-label="List view" aria-pressed={view === "list"} onClick={() => setV("list")}><Icon name="list" size={16} /></button>
            <button className={view === "grid" ? "on" : ""} aria-label="Grid view" aria-pressed={view === "grid"} onClick={() => setV("grid")}><Icon name="grid" size={16} /></button>
          </div>
          <label className="dbtn"><Icon name="plus" size={16} />Upload
            <input type="file" hidden multiple accept=".pdf,.png,.jpg,.jpeg,.bmp,.tif,.tiff,.webp,.xps,.epub" onChange={(e) => { pick(e.target.files); e.target.value = ""; }} /></label>
          <div className="dsearch"><Icon name="search" size={16} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search in documents…" aria-label="Search in documents" /></div>
          <div className="menu-wrap" ref={filterRef}>
            <button className={"dfilter" + (status !== "all" ? " on" : "")} aria-expanded={filterOpen} onClick={() => setFilterOpen(!filterOpen)}><Icon name="filter" size={16} />Filter</button>
            {filterOpen && (
              <div className="pop dfpop" role="menu">
                <h4>Status</h4>
                {STATUSES.map(([k, l]) => (
                  <button key={k} role="menuitemradio" aria-checked={status === k} className={status === k ? "sel" : ""} onClick={() => { setStatus(k); setFilterOpen(false); }}>
                    <span className="radio" />{l}</button>
                ))}
              </div>
            )}
          </div>
        </div>
      </header>

      <div className={"ddrop" + (over ? " over" : "")} onClick={() => ref.current.click()} role="button" tabIndex={0}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && ref.current.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files); }}>
        <p><Icon name="cloud" size={22} /><b>Drop files here</b> or <u>click to browse</u></p>
        <small>PDF, PNG, JPG, TIFF — scanned pages supported (Max 100 MB per file)</small>
        <input ref={ref} type="file" hidden multiple accept=".pdf,.png,.jpg,.jpeg,.bmp,.tif,.tiff,.webp,.xps,.epub" onChange={(e) => { pick(e.target.files); e.target.value = ""; }} />
      </div>

      <div className="dbar">
        <div className="dchips" role="tablist" aria-label="Filter by type">
          {CHIPS.map(([k, label, c]) => (
            <button key={k} role="tab" aria-selected={type === k} className={"dchip" + (type === k ? " on" : "")} onClick={() => setType(k)}>
              {c && <i style={{ background: c }} />}{label}<span>{counts[k] || 0}</span>
            </button>
          ))}
        </div>
        <label className="dsort">Sort by
          <select className="select" value={sort} onChange={(e) => setSort(e.target.value)}>{Object.entries(SORTS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select>
        </label>
      </div>

      {rows.length === 0 ? (
        <div className="dempty"><i><Icon name={all.length ? "search" : "file"} size={26} /></i>
          <b>{all.length ? "No documents match" : "No documents yet"}</b>
          <p>{all.length ? "Try a different search or filter." : "Upload once — every tool (Ask, Visual, Extract, Compare) uses your library."}</p>
          {filtersOn && <button className="btn" onClick={() => { setQ(""); setType("all"); setStatus("all"); }}>Clear filters</button>}</div>
      ) : view === "list" ? (
        <div className="dtbl-wrap">
          <table className="dtbl dtbl2">
            <thead><tr>
              <th className="c-chk"><input type="checkbox" aria-label="Use all listed documents" checked={allOn} disabled={!ready.length}
                onChange={() => ready.forEach((d) => (allOn ? sel.includes(d.id) && toggle(d.id) : !sel.includes(d.id) && toggle(d.id)))} /></th>
              <th>Document</th><th>Type</th><th className="n">Pages</th><th className="n">Tables</th><th className="n">Figures</th><th>Status</th><th>Date added</th><th className="a">Actions</th>
            </tr></thead>
            <tbody>
              {rows.map((d) => {
                const k = kindOf(d.name), st = d.stats || {};
                const [day, time] = d.created ? dateParts(d.created) : ["Uploading…", ""];
                return (
                  <tr key={d.id} className={sel.includes(d.id) ? "on" : ""}>
                    <td className="c-chk"><input type="checkbox" aria-label={`Use ${d.name}`} checked={sel.includes(d.id)} disabled={d.status !== "ready"} onChange={() => toggle(d.id)} /></td>
                    <td><div className="nm"><Thumb d={d} /><div><b title={d.name}>{d.name}</b>
                      <small>{d.error && d.status !== "ready" && d.status !== "uploading" ? <span className="warn">{d.error}</span> : fmtSize(d.size)}</small></div></div></td>
                    <td><span className={"tp " + k.toLowerCase()}>{k === "Other" ? "File" : k}</span></td>
                    <td className="n">{d.num_pages || "–"}</td><td className="n">{st.tables ?? "–"}</td><td className="n">{st.figures ?? "–"}</td>
                    <td><StatusCell d={d} /></td>
                    <td className="dt"><span>{day}</span><small>{time}</small></td>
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
              <Thumb d={d} />
              <b title={d.name}>{d.name}</b>
              <small>{d.num_pages ? `${d.num_pages} pages · ` : ""}{fmtSize(d.size)} · {d.created ? ago(d.created) : "Uploading…"}</small>
              <StatusCell d={d} />
              {actions(d)}
            </div>
          ))}
        </div>
      )}
      <p className="dnote">{rows.length} of {all.length} document{all.length === 1 ? "" : "s"} · {sel.length} in use across all tools</p>
    </section>
  );
}
