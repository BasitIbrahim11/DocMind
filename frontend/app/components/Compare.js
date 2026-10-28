"use client";
import { useState } from "react";
import { Chat } from "./Ask";
import { Badge, Card, DocSelect, Empty, post } from "./ui";

export default function Compare({ ready, sel, onSource, go }) {
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [tab, setTab] = useState("ask");
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);
  const A = a || sel[0] || ready[0]?.id, B = b || sel.find((x) => x !== (a || sel[0])) || ready.find((d) => d.id !== A)?.id;
  const ok = A && B && A !== B;

  const run = async () => {
    setBusy(true); setRes(null);
    try { setRes(await post("/compare", { a: A, b: B })); } catch (e) { setRes({ error: e.message }); }
    setBusy(false);
  };
  if (ready.length < 2) return <Empty icon="compare" title="Two documents needed" text="Upload at least two documents on the Dashboard — they appear here automatically."><button className="btn primary" onClick={() => go("dashboard")}>Go to Dashboard</button></Empty>;
  return (
    <div className="stack">
      <div className="toolbar vs">
        <div><label className="lbl">Document A</label><DocSelect docs={ready} value={A} onChange={setA} /></div>
        <span className="vs-pill">VS</span>
        <div><label className="lbl">Document B</label><DocSelect docs={ready} value={B} onChange={setB} /></div>
      </div>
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
        <Card title="Differences" action={<button className="btn primary" disabled={!ok || busy} onClick={run}>{busy ? "Comparing…" : "Run comparison"}</button>}>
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
  );
}
