"use client";
import { useRef, useState } from "react";
import { Badge, Card, Empty, fmtSize, Icon } from "./ui";

const Kpi = ({ label, value, hint, tone }) => (
  <div className={"kpi " + (tone || "")}><span>{label}</span><b>{value}</b><small>{hint}</small></div>
);
const ago = (iso) => {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  return s < 60 ? "just now" : s < 3600 ? Math.floor(s / 60) + " min ago" : s < 86400 ? Math.floor(s / 3600) + " h ago" : Math.floor(s / 86400) + " d ago";
};

function StatusCell({ d }) {
  if (d.status === "uploading") return d.error ? <Badge tone="bad">Failed</Badge> : (
    <div><div className="prog"><i style={{ width: d.pct * 100 + "%" }} /></div><small>Uploading {Math.round(d.pct * 100)}%</small></div>);
  if (d.status === "processing") return <div><div className="prog"><i style={{ width: d.progress * 100 + "%" }} /></div><small>{d.stage || "Processing"}</small></div>;
  if (d.status === "error") return <span title={d.error}><Badge tone="bad">Error</Badge></span>;
  return d.enriching ? <div><Badge tone="ok">Ready</Badge><small>{d.stage}…</small></div> : <Badge tone="ok">Ready</Badge>;
}

export default function Dashboard({ docs, pending, sel, toggle, remove, upload, go }) {
  const ref = useRef();
  const [over, setOver] = useState(false);
  const ready = docs.filter((d) => d.status === "ready");
  const sum = (k) => ready.reduce((a, d) => a + (d.stats?.[k] || 0), 0);
  const rows = [
    ...pending.map((p) => ({ id: p.tmp, name: p.name, status: "uploading", pct: p.pct, error: p.error, size: p.size })),
    ...docs,
  ];
  const storage = docs.reduce((a, d) => a + (d.size || 0), 0);
  const recent = docs.slice(0, 6);
  return (
    <div className="stack">
      <div className="kpis">
        <Kpi label="Documents" value={docs.length} hint={`${ready.length} ready · ${docs.length - ready.length} in progress`} />
        <Kpi label="Pages indexed" value={ready.reduce((a, d) => a + d.num_pages, 0)} hint="layout-aware" tone="b" />
        <Kpi label="Tables found" value={sum("tables")} hint="as structured data" tone="g" />
        <Kpi label="Charts & figures" value={sum("figures")} hint="visually analysed" tone="o" />
      </div>

      <div className="grid-2">
        <Card title="Document library" action={<span className="muted">{sel.length} in use across all tools</span>}>
          <div className={"drop" + (over ? " over" : "")} onClick={() => ref.current.click()}
            onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); upload([...e.dataTransfer.files]); }}>
            <Icon name="upload" size={22} />
            <div><b>Drop files here</b> or click to browse<small>PDF, PNG, JPG, TIFF — scanned pages supported</small></div>
            <input ref={ref} type="file" hidden multiple accept=".pdf,.png,.jpg,.jpeg,.bmp,.tif,.tiff,.webp,.xps,.epub"
              onChange={(e) => { upload([...e.target.files]); e.target.value = ""; }} />
          </div>
          {rows.length === 0 ? (
            <Empty icon="file" title="No documents yet" text="Upload once — every tool (Ask, Visual, Extract, Compare) uses your library." />
          ) : (
            <table className="tbl">
              <thead><tr><th title="Use in Ask / Visual / Extract / Compare">Use</th><th>Name</th><th>Pages</th><th>Tables</th><th>Figures</th><th>Status</th><th /></tr></thead>
              <tbody>
                {rows.map((d) => (
                  <tr key={d.id} className={sel.includes(d.id) ? "on" : ""}>
                    <td><input type="checkbox" checked={sel.includes(d.id)} disabled={d.status !== "ready"} onChange={() => toggle(d.id)} /></td>
                    <td className="nm">{d.name}{d.size ? <small>{fmtSize(d.size)}</small> : null}{d.error && d.status !== "ready" ? <small className="warn">{d.error}</small> : null}</td>
                    <td>{d.num_pages || "–"}</td><td>{d.stats?.tables ?? "–"}</td><td>{d.stats?.figures ?? "–"}</td>
                    <td><StatusCell d={d} /></td>
                    <td>{d.status !== "uploading" && <button className="icon-btn" title="Delete" onClick={() => remove(d.id)}><Icon name="trash" size={16} /></button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <div className="stack">
          <Card title="Recent activity" action={<span className="muted">{(storage / 1048576).toFixed(1)} MB stored</span>}>
            {recent.length === 0 ? <p className="muted">Nothing yet — uploads will appear here.</p> : (
              <ul className="feed">
                {recent.map((d) => (
                  <li key={d.id}>
                    <span className={"fd " + (d.status === "ready" ? "ok" : d.status === "error" ? "bad" : "wip")} />
                    <div><b>{d.name}</b><small>{d.status === "ready" ? `Ready · ${d.num_pages} pages` : d.status === "error" ? "Failed" : d.stage || "Processing"} · {ago(d.created)}</small></div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title="Start here">
            <div className="actions">
              {[["insights", "Document insights", "Summary, findings, risks, metrics", "insights"], ["ask", "Ask & reason", "Answers from the whole document", "chat"],
                ["visuals", "Visual intelligence", "Understand charts and figures", "chart"], ["compare", "Compare", "Differences and comparison Q&A", "compare"]].map(([k, t, s, ic]) => (
                <button key={k} className="action" onClick={() => go(k)}><Icon name={ic} /><div><b>{t}</b><small>{s}</small></div></button>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
