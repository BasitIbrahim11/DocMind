"use client";
import { useEffect, useState } from "react";
import { api, Badge, Card, Empty, Icon, Spinner } from "./ui";
import { usePrefs } from "./prefs";

const TONES = ["", "b", "g", "o"];
const KPI_ICONS = ["file", "insights", "table", "image"];
const METRIC_ICONS = ["target", "chart", "shield"];

const T = ({ icon, children }) => <span className="ins-ct"><i><Icon name={icon} size={16} /></i>{children}</span>;
const pdfLike = (n = "") => /\.pdf$/i.test(n);
const Sk = ({ w = "100%" }) => <i className="ins-sk" style={{ width: w }} />;

function Hero() {
  return (
    <section className="ins-hero">
      <div className="ins-hero-t">
        <span className="ins-tag"><Icon name="file" size={14} />Analyse your document</span>
        <h2>Turn documents into<br />meaningful <em>insights</em></h2>
        <p>Select a document from your library to view AI-generated summaries, key metrics, charts, figures and a structured outline.</p>
      </div>
      <div className="ins-hero-art" aria-hidden="true">
        <svg className="ins-orbit" viewBox="0 0 620 190" preserveAspectRatio="none" fill="none" stroke="#a9b3ee" strokeWidth="1.2" strokeDasharray="4 5">
          <path d="M70 70 C 20 110, 60 150, 150 150" /><path d="M550 70 C 600 110, 560 150, 470 150" />
        </svg>
        <Icon name="insights" size={16} /><Icon name="insights" size={16} />
        <div className="ins-sheet">
          <div className="ins-bars"><i /><i /><i /></div>
          <div className="ins-ln"><u /><u /><u /></div>
          <div className="ins-img"><Icon name="image" size={30} /></div>
          <div className="ins-ln w"><u /><u /></div>
        </div>
        <span className="ins-fc a"><i className="v"><Icon name="file" size={17} /></i><span>Key insights<br />& summaries</span></span>
        <span className="ins-fc b"><i className="bl"><Icon name="chart" size={17} /></i><span>Charts & figures<br />analysis</span></span>
        <span className="ins-fc c"><i className="g"><Icon name="table" size={17} /></i><span>Table extraction<br />& metrics</span></span>
        <span className="ins-fc d"><i className="o"><Icon name="list" size={17} /></i><span>Structured<br />outline</span></span>
      </div>
    </section>
  );
}

function Placeholder() {
  const [tab, setTab] = useState("sections");
  return (
    <>
      <div className="kpis ins-kpis">
        {[["Document Type", "Detected automatically"], ["Total Words", "Across all pages"], ["Tables", "Extracted"], ["Figures", "Detected"]].map(([l, s], i) => (
          <div key={l} className={"ins-k " + TONES[i]}><i>{i === 1 ? <span className="aa">Aa</span> : <Icon name={KPI_ICONS[i]} size={22} />}</i><div><span>{l}</span><b>–</b><small>{s}</small></div></div>
        ))}
      </div>
      <div className="ins-3">
        <Card title="Executive summary">
          <div className="ins-prompt"><Icon name="insights" size={20} /><div><b>Select a document to generate an AI-powered summary</b>
            <small>Get key findings, main topics, and important insights from your document.</small></div></div>
          <div className="ins-lines"><Sk /><Sk w="88%" /><Sk w="88%" /><Sk w="60%" /></div>
        </Card>
        <Card title="Key figures & charts">
          <div className="ins-figs">
            {[["Figure 1", "Chart", "chart"], ["Figure 2", "Chart", "chart"], ["Figure 3", "Image", "image"], ["Table 1", "Table", "table"]].map(([n, t, ic]) => (
              <div key={n} className="ins-fig"><div><Icon name={ic} size={26} /></div><span>{n}<em>{t}</em></span></div>
            ))}
          </div>
        </Card>
        <Card title="Document outline">
          <div className="ins-tabs">{[["sections", "Sections"], ["pages", "Pages"]].map(([k, l]) => (
            <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}</button>))}</div>
          <ol className="ins-ph">{[1, 2, 3, 4, 5].map((n) => <li key={n}><b>{n}</b><div><Sk /><Sk w="60%" /></div></li>)}</ol>
        </Card>
      </div>
    </>
  );
}

export default function Insights({ ready, openViewer, go }) {
  const { prefs } = usePrefs();
  const [target, setTarget] = useState(""); // nothing is analysed until the user picks a document
  const [ov, setOv] = useState(null);
  const [busy, setBusy] = useState(false);
  const [allMetrics, setAllMetrics] = useState(false);
  const exists = ready.some((d) => d.id === target);
  const enriching = !!ready.find((d) => d.id === target)?.enriching; // the AI pass is still running in the background
  const load = (refresh = false) => {
    setBusy(true);
    api(`/documents/${target}/overview${refresh ? "?refresh=true" : ""}`).then(setOv).catch((e) => setOv({ error: e.message })).finally(() => setBusy(false));
  };
  useEffect(() => {
    setOv(null); setAllMetrics(false);
    if (target && exists) load();
  }, [target, exists, prefs.ai_summaries, enriching]); // reloads when the background AI analysis finishes
  const doc = ready.find((d) => d.id === target);
  const open = (page) => openViewer({ doc_id: target, doc_name: doc?.name, page });
  const ask = (q) => { sessionStorage.setItem("docmind.q", q); go("ask"); };

  const picker = (
    <div className="ins-pick">
      <i className={pdfLike(doc?.name) ? "pdf" : ""}><Icon name="file" size={18} /></i>
      <select aria-label="Select document" disabled={!ready.length} value={exists ? target : ""} onChange={(e) => setTarget(e.target.value)}>
        <option value="">{ready.length ? "Select a document from your library…" : "No documents yet — upload one to get started"}</option>
        {ready.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
      </select>
      {ready.length ? <Icon name="chevron" size={16} /> : <button className="lnk" onClick={() => go("documents")}>Upload</button>}
    </div>
  );

  if (!exists) return (
    <div className="stack">
      <Hero />
      <Card title="Select document">{picker}</Card>
      <Placeholder />
    </div>
  );

  const arr = (v) => (Array.isArray(v) ? v : []);
  const metrics = arr(ov?.key_metrics).filter((m) => m && typeof m === "object");
  return (
    <div className="stack">
      <div className="ins-top">{picker}
        <button className="btn primary" disabled={busy} onClick={() => load(true)}><Icon name="refresh" size={15} />{busy ? "Analysing…" : "Re-analyse"}</button>
      </div>
      {!ov ? <Spinner label="Analysing document" /> : ov.error ? <Empty title="Not available" text={ov.error} /> : (
        <>
          {ov.stats && (
            <div className="kpis ins-kpis">
              <div className="ins-k"><i><Icon name="file" size={22} /></i><div><span>Document Type</span><b className="sm">{prefs.auto_detect ? ov.document_type : "Document"}</b><small>{prefs.auto_detect ? "Detected from content" : "Auto-detect is off"}</small></div></div>
              <div className="ins-k b"><i><span className="aa">Aa</span></i><div><span>Word Count</span><b>{ov.stats.words.toLocaleString()}</b><small>~{ov.stats.read_minutes} min read</small></div></div>
              <div className="ins-k g"><i><Icon name="table" size={22} /></i><div><span>Tables</span><b>{ov.stats.tables}</b><small>extracted</small></div></div>
              <div className="ins-k o"><i><Icon name="image" size={22} /></i><div><span>Figures</span><b>{ov.stats.figures}</b><small>detected</small></div></div>
            </div>
          )}
          <Card className="ins-sum">
            <div className="ins-sumrow">
              <i className="ins-sumic"><Icon name="insights" size={22} /></i>
              <div className="ins-sumbody">
                <div className="ins-sumhead"><h2>Executive Summary</h2><span className="ins-ai"><Icon name="insights" size={13} />AI summary</span></div>
                {ov.summary ? <p className="lead">{ov.summary}</p> : <p className="muted">No readable text found — this may be a scanned document that needs OCR.</p>}
                {arr(ov.topics).length > 0 && ov.summary_method === "ai" && <div className="chips">{arr(ov.topics).map((t, i) => <Badge key={i} tone="b">{t}</Badge>)}</div>}
              </div>
            </div>
            {enriching && prefs.ai_summaries && <div className="ins-note"><i>…</i><span>The AI is still analysing this document — this page updates by itself when it's done.</span></div>}
            {ov.summary_method !== "ai" && !enriching && (
              <div className="ins-note"><i>!</i><span>{prefs.ai_summaries
                ? <>Connect a model in <button className="lnk" onClick={() => go("settings")}>Settings</button> to get an AI summary with findings, risks and recommendations.</>
                : <>AI-generated summaries are turned off. Turn them on in <button className="lnk" onClick={() => go("settings")}>Settings</button>.</>}</span>
                <button onClick={() => go("settings")}>Open Settings<Icon name="arrow" size={13} /></button></div>
            )}
          </Card>

          {metrics.length > 0 && (
            <Card title={<T icon="chart">Key Figures & Metrics</T>} action={metrics.length > 3 && <button className="ins-more" onClick={() => setAllMetrics(!allMetrics)}>{allMetrics ? "Show fewer" : "View all metrics"}<Icon name="arrow" size={14} /></button>}>
              <div className={"ins-metrics" + (allMetrics ? " all" : "")}>{metrics.slice(0, allMetrics ? 12 : 3).map((m, i) => (
                <button key={i} className={"ins-m t" + (i % 3)} onClick={() => open(m.page || 1)}>
                  <i><Icon name={METRIC_ICONS[i % 3]} size={22} /></i>
                  <div><span>{m.name}</span><b>{m.value}</b></div><em>p. {m.page}</em>
                </button>
              ))}</div>
            </Card>
          )}
          {arr(ov.suggested_questions).length > 0 && (
            <Card title={<T icon="chat">Questions worth asking</T>}><div className="ins-q">{arr(ov.suggested_questions).map((q, i) => (
              <button key={i} onClick={() => ask(q)}><span>{q}</span><Icon name="arrow" size={14} /></button>))}</div></Card>
          )}
          <div className="grid-2 ins-2">
            <Card title={<T icon="file">Outline</T>}>
              {arr(ov.outline).length === 0 ? <p className="muted">No headings detected.</p> : (
                <ul className="ins-tree">{arr(ov.outline).map((o, i) => <li key={i}><button onClick={() => open(o.page)}><Icon name="chevron" size={11} /><i />{o.title}<small>p. {o.page}</small></button></li>)}</ul>
              )}
              {arr(ov.key_entities).length > 0 && <><h4>Key entities</h4><div className="chips">{arr(ov.key_entities).map((t, i) => <Badge key={i}>{t}</Badge>)}</div></>}
            </Card>
            <Card title={<T icon="list">Page by page</T>} action={<button className="ins-more" onClick={() => open(1)}>Go to page<Icon name="arrow" size={14} /></button>}>
              <ul className="ins-pp">{Object.entries(ov.page_summaries || {}).map(([p, sm0]) => {
                const sm = String(sm0 ?? "");
                const [h, ...rest] = sm.split(" — ");
                return <li key={p}><button onClick={() => open(+p)}><b>{p}</b><span>{rest.length ? <><strong>{h}</strong> — {rest.join(" — ")}</> : sm}</span><small>p. {p}</small></button></li>;
              })}</ul>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
