"use client";
import { useEffect, useRef, useState } from "react";
import { Badge, Icon, post } from "./ui";

const BASIS = {
  stated: ["Stated in document", "ok"], inferred: ["Inferred from document", "b"],
  general_knowledge: ["Outside knowledge", "warn"], not_in_document: ["Not in document", "bad"],
};

export function Answer({ m, onSource, onFollow }) {
  const [basis, tone] = BASIS[m.basis] || ["", ""];
  return (
    <div className="bubble a">
      <div className="txt">{m.answer}</div>
      {m.comparison?.length > 0 && (
        <table className="tbl cmp">
          <thead><tr><th>Aspect</th><th>Document A</th><th>Document B</th><th>Verdict</th></tr></thead>
          <tbody>{m.comparison.map((r, i) => <tr key={i}><td><b>{r.aspect}</b></td><td>{r.a}</td><td>{r.b}</td><td>{r.verdict}</td></tr>)}</tbody>
        </table>
      )}
      {m.reasoning?.length > 0 && (
        <details className="reason"><summary>Show reasoning ({m.reasoning.length} steps)</summary>
          <ol>{m.reasoning.map((s, i) => <li key={i}>{s}</li>)}</ol></details>
      )}
      <div className="meta">
        {basis && <Badge tone={tone}>{basis}</Badge>}
        {m.confidence !== undefined && (
          <span className="conf" title="Confidence"><i style={{ width: m.confidence * 100 + "%" }} /><em>{Math.round(m.confidence * 100)}%</em></span>
        )}
        {m.mode === "refusal" && <Badge tone="bad">Insufficient evidence</Badge>}
        {m.sources?.map((s, j) => (
          <button key={j} className="src" title={s.snippet} onClick={() => onSource({ ...s, name: s.doc_name })}>
            <Icon name="eye" size={13} />{s.side ? s.side + " · " : ""}{s.doc_name} · p.{s.page}{s.kind !== "text" ? " · " + s.kind : ""}
          </button>
        ))}
      </div>
      {m.follow_ups?.length > 0 && (
        <div className="follow">{m.follow_ups.map((f, i) => <button key={i} onClick={() => onFollow(f)}>{f}</button>)}</div>
      )}
    </div>
  );
}

export function Chat({ ask, enabled, placeholder, starters, onSource, autoPrompt, go }) {
  const [q, setQ] = useState("");
  const [msgs, setMsgs] = useState([]);
  const [busy, setBusy] = useState(false);
  const end = useRef();
  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth" }); }, [msgs, busy]);
  useEffect(() => {
    if (!autoPrompt || !enabled) return;
    const pre = sessionStorage.getItem("docmind.q");
    if (pre) { sessionStorage.removeItem("docmind.q"); send(pre); }
  }, [enabled]);

  const send = async (text) => {
    const question = (text ?? q).trim();
    if (!question || busy || !enabled) return;
    setQ(""); setBusy(true);
    const history = msgs.reduce((h, m, i) => (m.role === "a" && msgs[i - 1] ? [...h, { q: msgs[i - 1].text, a: m.answer }] : h), []);
    setMsgs((m) => [...m, { role: "q", text: question }]);
    try {
      const r = await ask(question, history);
      setMsgs((m) => [...m, { role: "a", ...r }]);
      if (r.sources?.[0] && r.grounded !== false) onSource?.({ ...r.sources[0], name: r.sources[0].doc_name });
    } catch (e) { setMsgs((m) => [...m, { role: "a", answer: "Error: " + e.message, error: true }]); }
    setBusy(false);
  };

  return (
    <div className="chat">
      <div className="thread">
        {msgs.length === 0 && (
          <div className="welcome">
            <div className="orb"><Icon name="insights" size={26} /></div>
            <h2>{enabled ? "What would you like to know?" : "Select documents to begin"}</h2>
            <p>{enabled ? "DocMind reasons over the entire document — text, tables and charts — not just matching sentences." : "Your uploaded library is shared across every tool. Upload on the Dashboard and documents appear here automatically."}</p>
            {!enabled && go && <button className="btn primary" onClick={() => go("dashboard")}>Go to Dashboard</button>}
            {enabled && <div className="starters">{starters.map((s) => <button key={s} onClick={() => send(s)}>{s}</button>)}</div>}
          </div>
        )}
        {msgs.map((m, i) => m.role === "q"
          ? <div key={i} className="bubble q">{m.text}</div>
          : m.error ? <div key={i} className="bubble a err">{m.answer}</div>
            : <Answer key={i} m={m} onSource={onSource} onFollow={send} />)}
        {busy && <div className="bubble a"><span className="dots"><i /><i /><i /></span> Analysing the document…</div>}
        <div ref={end} />
      </div>
      <div className="composer">
        <input value={q} placeholder={enabled ? placeholder : "Select a document first"} disabled={!enabled}
          onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && send()} />
        <button className="btn primary" disabled={busy || !enabled || !q.trim()} onClick={() => send()}><Icon name="send" size={16} />Ask</button>
      </div>
    </div>
  );
}

export default function Ask({ sel, onSource, go }) {
  return (
    <Chat enabled={sel.length > 0} onSource={onSource} autoPrompt go={go}
      placeholder="Ask anything — facts, trends, risks, implications, calculations…"
      starters={["Summarize this document in 5 bullet points", "What are the most important insights and risks?",
        "Which chart or table best supports the main conclusion?", "What conclusions can you draw that the text doesn't say outright?"]}
      ask={(question, history) => post("/ask", { question, doc_ids: sel, history })} />
  );
}
