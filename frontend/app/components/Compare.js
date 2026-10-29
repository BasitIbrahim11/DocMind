"use client";
import { useState } from "react";
import { Chat } from "./Ask";
import { Badge, Card, Icon, post } from "./ui";

const FEATS = [
  ["scale", "#8b5cf6", "#efe7ff", "Identify differences", "Find key changes and compare information", "diff"],
  ["filesearch", "#22a06b", "#e0f5ea", "Side-by-side view", "Analyze content with clear comparisons", "diff"],
  ["chart", "#3b82f6", "#e3eeff", "AI-powered insights", "Get summaries and comparison highlights", "ask"],
];

function Sheet({ x, y, rot, tag, tagColor, tile, tileBg, children }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${rot})`} filter="url(#sh)">
      <rect width="190" height="250" rx="16" fill="#fff" />
      <rect x="22" y="26" width="62" height="22" rx="7" fill={tagColor} /><text x="53" y="41" textAnchor="middle" fontSize="12" fontWeight="800" fill="#fff">{tag}</text>
      <rect x="28" y="62" width="50" height="50" rx="10" fill={tileBg} />{tile}
      <g fill="#e6e9f7"><rect x="96" y="34" width="70" height="7" rx="3.5" /><rect x="96" y="54" width="60" height="6" rx="3" /><rect x="96" y="70" width="70" height="6" rx="3" /><rect x="96" y="86" width="52" height="6" rx="3" />
        <rect x="26" y="130" width="140" height="6" rx="3" /><rect x="26" y="146" width="110" height="6" rx="3" /><rect x="26" y="162" width="130" height="6" rx="3" /></g>
      <rect x="92" y="180" width="70" height="52" rx="8" fill="#e7e3fb" />{children}
    </g>
  );
}

function Art() {
  return (
    <div className="cp-art" aria-hidden="true">
      <svg viewBox="0 0 960 290" fill="none">
        <defs><filter id="sh" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="10" stdDeviation="12" floodColor="#5b5bf0" floodOpacity=".16" /></filter></defs>
        <g stroke="#c4caf5" strokeWidth="1.2" strokeDasharray="4 5">
          <path d="M150 220 C 120 120, 260 20, 400 30" /><path d="M810 215 C 850 130, 760 40, 620 36" /><path d="M170 245 C 260 290, 360 275, 420 240" /><path d="M780 250 C 700 290, 610 275, 560 240" />
        </g>
        <g fill="#6b6bf5"><path d="M214 40l6 15 15 6-15 6-6 15-6-15-15-6 15-6z" /><path d="M740 50l5 12 12 5-12 5-5 12-5-12-12-5 12-5z" fill="#2b5cf0" /><path d="M120 250l5 11 11 5-11 5-5 11-5-11-11-5 11-5z" opacity=".7" /><path d="M815 258l5 11 11 5-11 5-5 11-5-11-11-5 11-5z" opacity=".7" /></g>
        <Sheet x="262" y="22" rot="-4" tag="PDF" tagColor="#c026a8" tileBg="#fde4e4"
          tile={<path d="M42 100c8-14 10-26 6-32-4 8-2 20 12 30-10-2-20 0-28 8 6-6 12-4 10-6z" stroke="#ef4444" strokeWidth="3" fill="none" strokeLinecap="round" />}>
          <path d="M100 224l12-20 12 10 10-18 14 28z" fill="#8b7cf0" /></Sheet>
        <Sheet x="510" y="14" rot="4" tag="DOC" tagColor="#2b6cf0" tileBg="#cfe0ff"
          tile={<text x="53" y="100" textAnchor="middle" fontSize="30" fontWeight="800" fill="#2b6cf0">W</text>}>
          <path d="M100 224l12-20 12 10 10-18 14 28z" fill="#5aa2f5" /></Sheet>
        <circle cx="480" cy="120" r="34" fill="#fff" stroke="#2b5cf0" strokeWidth="2.5" filter="url(#sh)" />
        <g stroke="#2b5cf0" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M464 112h30 M488 104l8 8-8 8" /><path d="M496 130h-30 M472 122l-8 8 8 8" /></g>
      </svg>
      <span className="cp-chip l"><i><Icon name="filesearch" size={20} /></i>Find key<br />differences</span>
      <span className="cp-chip r"><i><Icon name="chart" size={20} /></i>Compare<br />content & insights</span>
    </div>
  );
}

function Picker({ n, color, bg, icon, docs, value, onChange, other }) {
  return (
    <div className="cp-pick">
      <i style={{ background: bg, color }}><Icon name={icon} size={24} /></i>
      <div>
        <b>Document {n}</b>
        <label className="cp-sel">
          <Icon name="clip" size={18} />
          <select aria-label={`Document ${n}`} value={value} disabled={!docs.length} onChange={(e) => onChange(e.target.value)}>
            <option value="">{docs.length ? "Select document…" : "No documents ready yet"}</option>
            {docs.map((d) => <option key={d.id} value={d.id} disabled={d.id === other}>{d.name}</option>)}
          </select>
          <Icon name="chevron" size={16} />
        </label>
      </div>
    </div>
  );
}

export default function Compare({ ready, onSource, go }) {
  const [a, setA] = useState(""); // nothing is compared until the user picks two documents
  const [b, setB] = useState("");
  const [tab, setTab] = useState("ask");
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);
  const A = ready.some((d) => d.id === a) ? a : "", B = ready.some((d) => d.id === b) ? b : "";
  const ok = A && B && A !== B;
  const reset = () => setRes(null);
  const swap = () => { setA(B); setB(A); reset(); };

  const run = async () => {
    setBusy(true); setRes(null);
    try { setRes(await post("/compare", { a: A, b: B })); } catch (e) { setRes({ error: e.message }); }
    setBusy(false);
  };

  return (
    <div className="cp">
      <Art />
      <h1 className="cp-h">Compare documents <em>side by side</em></h1>
      <p className="cp-sub">Select at least two documents from your library to compare their content, find differences, and get AI-powered insights.</p>

      <section className="cp-card">
        <div className="cp-ch"><i><Icon name="file" size={22} /></i><div><b>Select documents to compare</b><small>Choose two documents from your library</small></div></div>
        <div className="cp-row">
          <Picker n={1} color="#8b3fe0" bg="#efe3fd" icon="filesearch" docs={ready} value={A} other={B} onChange={(v) => { setA(v); reset(); }} />
          <button className="cp-swap" aria-label="Swap documents" title="Swap documents" disabled={!A && !B} onClick={swap}><Icon name="swap" size={20} /></button>
          <Picker n={2} color="#2b6cf0" bg="#e3eeff" icon="filesearch" docs={ready} value={B} other={A} onChange={(v) => { setB(v); reset(); }} />
        </div>
        {ready.length < 2 && <p className="cp-hint">You need at least two ready documents. <button className="lnk" onClick={() => go("documents")}>Upload documents</button></p>}
      </section>

      {!ok ? (
        <div className="cp-feats">
          {FEATS.map(([ic, c, bg, t, d]) => (
            <div key={t} className="cp-feat"><i style={{ background: bg, color: c }}><Icon name={ic} size={26} /></i><div><b>{t}</b><span>{d}</span></div></div>
          ))}
        </div>
      ) : (
        <div className="stack cp-work">
          <div className="seg">
            <button className={tab === "ask" ? "on" : ""} onClick={() => setTab("ask")}>Ask comparison questions</button>
            <button className={tab === "diff" ? "on" : ""} onClick={() => setTab("diff")}>Page-by-page differences</button>
          </div>
          {tab === "ask" && (
            <Card className="chat-card">
              <Chat key={A + B} enabled={ok} onSource={onSource}
                placeholder="e.g. How do the revenue figures differ between the two documents?"
                starters={["What are the main differences between these documents?", "Which document is more recent or more complete?",
                  "Do any numbers or conclusions contradict each other?", "What was added or removed in B compared to A?"]}
                ask={(question, history) => post("/compare/ask", { a: A, b: B, question, history })} />
            </Card>
          )}
          {tab === "diff" && (
            <Card title="Differences" action={<button className="btn primary" disabled={busy} onClick={run}>{busy ? "Comparing…" : "Run comparison"}</button>}>
              {!res && <p className="muted">Run the comparison to align pages and see every change.</p>}
              {res?.error && <p className="warn">{res.error}</p>}
              {res?.pages && (
                <>
                  <div className="chips"><Badge tone="b">Similarity {Math.round(res.similarity * 100)}%</Badge><Badge tone={res.changed_pages ? "warn" : "ok"}>{res.changed_pages} changed pages</Badge></div>
                  {res.summary && <div className="note">{res.summary}</div>}
                  {res.pages.filter((p) => p.changed || !p.a_page || !p.b_page).map((p, i) => (
                    <div key={i} className="diff">
                      <h4>A p.{p.a_page ?? "—"} ↔ B p.{p.b_page ?? "—"} <Badge>sim {p.similarity}</Badge></h4>
                      {p.removed.slice(0, 12).map((l, j) => <div key={"r" + j} className="del">− {l}</div>)}
                      {p.added.slice(0, 12).map((l, j) => <div key={"a" + j} className="add">+ {l}</div>)}
                    </div>
                  ))}
                </>
              )}
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
