"use client";
import { useEffect, useState } from "react";
import { Answer } from "./Ask";
import { Art, AskBar, FeatureCards, SelectCard } from "./AiShell";
import { api, Badge, Empty, Icon, post, Spinner } from "./ui";

const list = (x) => (Array.isArray(x) ? x : x ? [String(x)] : []); // model output may be a string instead of a list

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
        {list(a?.reasoning).length > 0 && <details className="reason"><summary>Model reasoning ({list(a.reasoning).length} steps)</summary><ol>{list(a.reasoning).map((s, i) => <li key={i}>{String(s)}</li>)}</ol></details>}
        {a?.relevance && <p><b>Why it matters:</b> {a.relevance}</p>}
        {list(a?.anomalies).length > 0 && <p className="warn">Anomalies: {list(a.anomalies).join("; ")}</p>}
        {a?.trend && <p><b>Trend:</b> {a.trend}</p>}
        {list(a?.key_insights).length > 0 && <ul>{list(a.key_insights).map((k, i) => <li key={i}>{String(k)}</li>)}</ul>}
        {(Array.isArray(a?.series) ? a.series : []).map((s, i) => (
          <table key={i} className="tbl mini"><thead><tr><th colSpan={2}>{s.name}</th></tr></thead>
            <tbody>{(Array.isArray(s.points) ? s.points : []).map((p, j) => <tr key={j}><td>{p.label}</td><td>{p.value}</td></tr>)}</tbody></table>
        ))}
        {a?.ocr_text && <details><summary>Text in figure</summary><p className="muted">{a.ocr_text}</p></details>}
        <div className="row">
          <button className="btn" disabled={busy} onClick={analyze}>{busy ? "Analysing…" : a?.method === "vlm" ? "Re-analyse" : "Analyse with AI"}</button>
        </div>
        <div className="row">
          <input className="input" value={q} placeholder="Ask about this figure…" onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && ask()} />
          <button className="btn primary" onClick={ask}><Icon name="send" size={15} /></button>
        </div>
        {ans && <div className="note">{ans.answer}{list(ans.reasoning).length > 0 && <details className="reason"><summary>Show reasoning</summary><ol>{list(ans.reasoning).map((s, i) => <li key={i}>{String(s)}</li>)}</ol></details>}</div>}
      </div>
    </div>
  );
}

const FEATURES = [
  ["image", "#7c5cf0", "Understand figures", "Get explanations for charts, graphs and images"],
  ["file", "#22a06b", "Summarize visual content", "Extract key insights from complex visuals"],
  ["chart", "#3b82f6", "Analyze tables & charts", "Quickly interpret data and visual patterns"],
];
const PROMPTS = {
  "Understand figures": "Explain each chart, graph and image in these documents and what it shows.",
  "Summarize visual content": "Summarize the key insights from the charts, figures and images in these documents.",
  "Analyze tables & charts": "Interpret the data and trends in the tables and charts, and point out anything unusual.",
};

export default function Visuals({ ready, sel, onSelect, openViewer, go }) {
  const ids = sel.filter((i) => ready.some((d) => d.id === i));
  const key = ids.join(",");
  const [figs, setFigs] = useState({}); // doc id -> figures, null while loading
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState("");
  const [answers, setAnswers] = useState([]); // newest first: { question, ...answer }
  useEffect(() => {
    ids.filter((i) => !(i in figs)).forEach((i) => {
      setFigs((f) => ({ ...f, [i]: null }));
      api(`/documents/${i}/visuals`).then((r) => setFigs((f) => ({ ...f, [i]: r }))).catch(() => setFigs((f) => ({ ...f, [i]: [] })));
    });
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const send = async (text) => {
    const question = (text ?? q).trim();
    if (!question || busy) return;
    if (!ids.length) return setHint("Select at least one document first.");
    setHint(""); setQ(""); setBusy(true);
    try {
      const r = await post("/ask", { question, doc_ids: ids });
      setAnswers((a) => [{ question, ...r }, ...a]);
    } catch (e) { setAnswers((a) => [{ question, answer: "Error: " + e.message, error: true }, ...a]); }
    setBusy(false);
  };
  const change = (v) => { onSelect(v); if (v.length) setHint(""); };
  const pick = (title) => (ids.length ? send(PROMPTS[title]) : setHint("Select at least one document first."));

  const docs = ids.map((i) => ready.find((d) => d.id === i));
  const total = docs.reduce((a, d) => a + (figs[d.id]?.length || 0), 0);
  const loaded = docs.every((d) => figs[d.id]);
  return (
    <div className="ai">
      <div className="ai-main">
        <SelectCard docs={ready} value={ids} onChange={change} hint={hint} className="vsel" />
        {ids.length === 0 ? (
          <div className="ai-wrap ai-land">
            <Art src="/visual-art.png" className="vis" />
            <h1>Select document(s) to <em>get started</em></h1>
            <p>Choose one or more documents from your library and explore their charts, figures and images with AI-powered insights.</p>
            {ready.length === 0 && <p className="ai-empty">No documents are ready yet. <button className="ax-lnk" onClick={() => go("documents")}>Upload one</button> to get started.</p>}
            <FeatureCards items={FEATURES} onPick={pick} />
          </div>
        ) : (
          <div className="stack vres">
            {(answers.length > 0 || busy) && (
              <div className="vans">
                {busy && <div className="bubble a"><span className="dots"><i /><i /><i /></span> Analysing the documents…</div>}
                {answers.map((a, i) => (
                  <div key={i} className="vans-i">
                    <div className="bubble q">{a.question}</div>
                    {a.error ? <div className="bubble a err">{a.answer}</div> : <Answer m={a} onSource={(s) => openViewer({ ...s, name: s.doc_name })} onFollow={send} />}
                  </div>
                ))}
              </div>
            )}
            {loaded && <p className="muted vcount">{total} figure{total === 1 ? "" : "s"} across {ids.length} document{ids.length === 1 ? "" : "s"}</p>}
            {docs.map((d) => (
              <section key={d.id} className="vdoc">
                {ids.length > 1 && <h3 className="vdoc-h"><Icon name="file" size={16} />{d.name}{figs[d.id] && <small>{figs[d.id].length} figure{figs[d.id].length === 1 ? "" : "s"}</small>}</h3>}
                {!figs[d.id] ? <Spinner label={`Finding charts and figures in ${d.name}`} /> : figs[d.id].length === 0 ? (
                  <Empty icon="chart" title="No charts or figures found" text={`${d.name} has no embedded images or vector charts.`} />
                ) : (
                  <div className="figs">{figs[d.id].map((f) => (
                    <FigureCard key={f.page + "_" + f.index} doc={d.id} f={f}
                      onOpen={() => openViewer({ doc_id: d.id, doc_name: d.name, page: f.page, bbox: f.bbox })} />
                  ))}</div>
                )}
              </section>
            ))}
          </div>
        )}
      </div>
      <AskBar value={q} onChange={(v) => { setQ(v); if (hint) setHint(""); }} onSend={() => send()} busy={busy} placeholder="Ask a question about your selected document(s)…" />
    </div>
  );
}
