"use client";
import { useEffect, useState } from "react";
import { api, Badge, DocSelect, Empty, Icon, post, Spinner } from "./ui";

function FigureCard({ doc, f, onOpen }) {
  const [a, setA] = useState(f.analysis);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState("");
  const [ans, setAns] = useState(null);
  const base = `/documents/${doc}/visuals/${f.page}/${f.index}`;
  const analyze = async () => { setBusy(true); try { setA(await post(base + "/analyze", {})); } catch {} setBusy(false); };
  const ask = async () => { if (!q.trim()) return; setAns({ answer: "Reasoning…" }); try { setAns(await post(base + "/ask", { question: q })); } catch (e) { setAns({ answer: e.message }); } };
  return (
    <div className="fig">
      <img src={`/api${base}/image`} alt="figure" onClick={onOpen} />
      <div className="fig-body">
        <div className="row-between">
          <b>Page {f.page}{a?.type ? " · " + a.type : ""}</b>
          <Badge tone={a?.method === "vlm" ? "ok" : ""}>{a?.method === "vlm" ? "AI analysed" : "Basic"}</Badge>
        </div>
        {(a?.title || f.caption) && <p className="muted">{a?.title || f.caption}</p>}
        {a?.description && <p>{a.description}</p>}
        {a?.reasoning?.length > 0 && <details className="reason"><summary>Model reasoning ({a.reasoning.length} steps)</summary><ol>{a.reasoning.map((s, i) => <li key={i}>{s}</li>)}</ol></details>}
        {a?.relevance && <p><b>Why it matters:</b> {a.relevance}</p>}
        {a?.anomalies?.length > 0 && <p className="warn">Anomalies: {a.anomalies.join("; ")}</p>}
        {a?.trend && <p><b>Trend:</b> {a.trend}</p>}
        {a?.key_insights?.length > 0 && <ul>{a.key_insights.map((k, i) => <li key={i}>{k}</li>)}</ul>}
        {a?.series?.map((s, i) => (
          <table key={i} className="tbl mini"><thead><tr><th colSpan={2}>{s.name}</th></tr></thead>
            <tbody>{s.points?.map((p, j) => <tr key={j}><td>{p.label}</td><td>{p.value}</td></tr>)}</tbody></table>
        ))}
        {a?.ocr_text && <details><summary>Text in figure</summary><p className="muted">{a.ocr_text}</p></details>}
        <div className="row">
          <button className="btn" disabled={busy} onClick={analyze}>{busy ? "Analysing…" : a?.method === "vlm" ? "Re-analyse" : "Analyse with AI"}</button>
        </div>
        <div className="row">
          <input className="input" value={q} placeholder="Ask about this figure…" onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && ask()} />
          <button className="btn primary" onClick={ask}><Icon name="send" size={15} /></button>
        </div>
        {ans && <div className="note">{ans.answer}{ans.reasoning?.length > 0 && <details className="reason"><summary>Show reasoning</summary><ol>{ans.reasoning.map((s, i) => <li key={i}>{s}</li>)}</ol></details>}</div>}
      </div>
    </div>
  );
}

export default function Visuals({ ready, sel, openViewer, go }) {
  const [id, setId] = useState("");
  const target = id || sel[0] || ready[0]?.id;
  const [figs, setFigs] = useState(null);
  useEffect(() => {
    if (!target) return;
    setFigs(null);
    api(`/documents/${target}/visuals`).then(setFigs).catch(() => setFigs([]));
  }, [target]);
  const doc = ready.find((d) => d.id === target);
  if (!ready.length) return <Empty icon="chart" title="No documents ready" text="Upload a document on the Dashboard — it will appear here automatically."><button className="btn primary" onClick={() => go("dashboard")}>Go to Dashboard</button></Empty>;
  return (
    <div className="stack">
      <div className="toolbar"><DocSelect docs={ready} value={target} onChange={setId} /></div>
      {!figs ? <Spinner label="Finding charts and figures" /> : figs.length === 0 ? (
        <Empty icon="chart" title="No charts or figures found" text="This document has no embedded images or vector charts." />
      ) : (
        <div className="figs">{figs.map((f) => (
          <FigureCard key={f.page + "_" + f.index} doc={target} f={f}
            onOpen={() => openViewer({ doc_id: target, doc_name: doc?.name, page: f.page, bbox: f.bbox })} />
        ))}</div>
      )}
    </div>
  );
}
