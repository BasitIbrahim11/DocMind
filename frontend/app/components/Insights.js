"use client";
import { useEffect, useState } from "react";
import { api, Badge, Card, DocSelect, Empty, Icon, Spinner } from "./ui";

const List = ({ items, tone }) => (
  <ul className="ilist">{items.map((t, i) => <li key={i} className={tone}>{t}</li>)}</ul>
);

export default function Insights({ ready, sel, openViewer, go }) {
  const [id, setId] = useState("");
  const target = id || sel[0] || ready[0]?.id;
  const [ov, setOv] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = (refresh = false) => {
    if (!target) return;
    setBusy(true);
    api(`/documents/${target}/overview${refresh ? "?refresh=true" : ""}`).then(setOv).catch((e) => setOv({ error: e.message })).finally(() => setBusy(false));
  };
  useEffect(() => { setOv(null); load(); }, [target]);
  const doc = ready.find((d) => d.id === target);
  const open = (page) => openViewer({ doc_id: target, doc_name: doc?.name, page });
  if (!ready.length) return <Empty icon="insights" title="No documents ready" text="Upload a document on the Dashboard — it will appear here automatically.">
    <button className="btn primary" onClick={() => go("dashboard")}>Go to Dashboard</button></Empty>;
  return (
    <div className="stack">
      <div className="row-between">
        <div className="toolbar"><DocSelect docs={ready} value={target} onChange={setId} /></div>
        <button className="btn" disabled={busy} onClick={() => load(true)}><Icon name="refresh" size={15} />{busy ? "Analysing…" : "Re-analyse"}</button>
      </div>
      {!ov ? <Spinner label="Analysing document" /> : ov.error ? <Empty title="Not available" text={ov.error} /> : (
        <>
          {ov.stats && (
            <div className="kpis">
              <div className="kpi"><span>Type</span><b className="sm">{ov.document_type}</b><small>detected</small></div>
              <div className="kpi b"><span>Words</span><b>{ov.stats.words.toLocaleString()}</b><small>~{ov.stats.read_minutes} min read</small></div>
              <div className="kpi g"><span>Tables</span><b>{ov.stats.tables}</b><small>extracted</small></div>
              <div className="kpi o"><span>Figures</span><b>{ov.stats.figures}</b><small>detected</small></div>
            </div>
          )}
          <Card title="Executive summary" action={<Badge tone={ov.summary_method === "ai" ? "ok" : "warn"}>{ov.summary_method === "ai" ? "AI-generated" : "Extractive (no model)"}</Badge>}>
            {ov.summary ? <p className="lead">{ov.summary}</p> : <p className="muted">No readable text found — this may be a scanned document that needs OCR.</p>}
            {ov.summary_method !== "ai" && <p className="hint">Connect a model in <button className="lnk" onClick={() => go("settings")}>Settings</button> to get an AI summary with findings, risks and recommendations.</p>}
            {ov.topics?.length > 0 && <div className="chips">{ov.topics.map((t, i) => <Badge key={i} tone="b">{t}</Badge>)}</div>}
          </Card>

          {(ov.key_findings?.length > 0 || ov.risks?.length > 0 || ov.opportunities?.length > 0 || ov.recommendations?.length > 0) && (
            <div className="grid-3">
              {ov.key_findings?.length > 0 && <Card title="Key findings"><List items={ov.key_findings} tone="f" /></Card>}
              {ov.risks?.length > 0 && <Card title="Risks & gaps"><List items={ov.risks} tone="r" /></Card>}
              {ov.opportunities?.length > 0 && <Card title="Opportunities"><List items={ov.opportunities} tone="o" /></Card>}
              {ov.recommendations?.length > 0 && <Card title="Recommendations"><List items={ov.recommendations} tone="f" /></Card>}
            </div>
          )}
          {ov.reasoning?.length > 0 && <Card title="How the AI reached these conclusions"><ol className="steps">{ov.reasoning.map((s, i) => <li key={i}>{s}</li>)}</ol></Card>}

          {ov.key_metrics?.length > 0 && (
            <Card title="Key figures & metrics">
              <div className="kpis">{ov.key_metrics.slice(0, 8).map((m, i) => (
                <button key={i} className="kpi link" onClick={() => open(m.page || 1)}><span>{m.name}</span><b className="sm">{m.value}</b><small>page {m.page}</small></button>
              ))}</div>
            </Card>
          )}
          {ov.suggested_questions?.length > 0 && (
            <Card title="Questions worth asking"><div className="follow">{ov.suggested_questions.map((q, i) => <button key={i} onClick={() => { sessionStorage.setItem("docmind.q", q); go("ask"); }}>{q}</button>)}</div></Card>
          )}
          <div className="grid-2">
            <Card title="Outline">
              {ov.outline.length === 0 ? <p className="muted">No headings detected.</p> : (
                <ul className="outline">{ov.outline.map((o, i) => <li key={i}><button onClick={() => open(o.page)}>{o.title}<small>p.{o.page}</small></button></li>)}</ul>
              )}
              {ov.key_entities?.length > 0 && <><h4>Key entities</h4><div className="chips">{ov.key_entities.map((t, i) => <Badge key={i}>{t}</Badge>)}</div></>}
            </Card>
            <Card title="Page by page">
              <ul className="pages">{Object.entries(ov.page_summaries).map(([p, s]) => <li key={p}><button onClick={() => open(+p)}><b>{p}</b><span>{s}</span></button></li>)}</ul>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
