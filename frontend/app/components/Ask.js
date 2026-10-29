"use client";
import { useEffect, useRef, useState } from "react";
import { Art, AskBar, FeatureCards, SelectCard } from "./AiShell";
import { Badge, Icon, post } from "./ui";
import { usePrefs } from "./prefs";

const BASIS = {
  stated: ["Stated in document", "ok"], inferred: ["Inferred from document", "b"],
  general_knowledge: ["Outside knowledge", "warn"], not_in_document: ["Not in document", "bad"],
};

export function Answer({ m, onSource, onFollow }) {
  const [basis, tone] = BASIS[m.basis] || ["", ""];
  const { prefs } = usePrefs();
  const cite = prefs.citation_style; // inline chips | numbered footnotes | hidden (Settings → Citation style)
  const srcLabel = (s) => `${s.side ? s.side + " · " : ""}${s.doc_name} · p.${s.page}${s.kind !== "text" ? " · " + s.kind : ""}`;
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
        {cite === "inline" && m.sources?.map((s, j) => (
          <button key={j} className="src" title={s.snippet} onClick={() => onSource({ ...s, name: s.doc_name })}>
            <Icon name="eye" size={13} />{srcLabel(s)}
          </button>
        ))}
      </div>
      {cite === "footnote" && m.sources?.length > 0 && (
        <ol className="foot">{m.sources.map((s, j) => (
          <li key={j}><button title={s.snippet} onClick={() => onSource({ ...s, name: s.doc_name })}>{srcLabel(s)}</button></li>
        ))}</ol>
      )}
      {prefs.followups && m.follow_ups?.length > 0 && (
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

const FEATURES = [
  ["chat", "#7c5cf0", "Answer questions", "Get accurate answers from your documents"],
  ["file", "#22a06b", "Summarize content", "Quickly understand long documents"],
  ["chart", "#3b82f6", "Analyze tables & charts", "Extract insights from data and figures"],
];
const PROMPTS = {
  "Answer questions": "What are the most important insights and risks in these documents?",
  "Summarize content": "Summarize these documents in 5 bullet points.",
  "Analyze tables & charts": "Which tables and charts best support the main conclusions, and what do they show?",
};

export default function Ask({ ready, sel, onSelect, onSource, go }) {
  const [q, setQ] = useState("");
  const { prefs, uid } = usePrefs();
  const CHAT = `docmind.chat.${uid}`;
  const [msgs, setMsgs] = useState(() => { // "Save chat history" (Settings): the conversation survives leaving the page
    if (!prefs.save_chat) return [];
    try { return JSON.parse(localStorage.getItem(CHAT) || "[]"); } catch { return []; }
  });
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState("");
  const end = useRef();
  useEffect(() => {
    try {
      if (prefs.save_chat && msgs.length) localStorage.setItem(CHAT, JSON.stringify(msgs.slice(-60)));
      else localStorage.removeItem(CHAT);
    } catch {}
  }, [msgs, prefs.save_chat]);
  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [msgs, busy]);
  useEffect(() => { // a question sent from the search box or from Insights
    const pre = sessionStorage.getItem("docmind.q");
    if (!pre) return;
    sessionStorage.removeItem("docmind.q");
    if (sel.length) send(pre); else { setQ(pre); setHint("Select at least one document, then press Ask."); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const send = async (text) => {
    const question = (text ?? q).trim();
    if (!question || busy) return;
    if (!sel.length) return setHint("Select at least one document first.");
    setHint(""); setQ(""); setBusy(true);
    const history = msgs.reduce((h, m, i) => (m.role === "a" && msgs[i - 1] ? [...h, { q: msgs[i - 1].text, a: m.answer }] : h), []);
    setMsgs((m) => [...m, { role: "q", text: question }]);
    try {
      const r = await post("/ask", { question, doc_ids: sel, history });
      setMsgs((m) => [...m, { role: "a", ...r }]);
      if (r.sources?.[0] && r.grounded !== false) onSource?.({ ...r.sources[0], name: r.sources[0].doc_name });
    } catch (e) { setMsgs((m) => [...m, { role: "a", answer: "Error: " + e.message, error: true }]); }
    setBusy(false);
  };
  const change = (ids) => { onSelect(ids); if (ids.length) setHint(""); };
  const pick = (title) => (sel.length ? send(PROMPTS[title]) : setHint("Select at least one document first."));
  const chat = msgs.length > 0;

  return (
    <div className="ai">
      <div className="ai-main">
        {!chat ? (
          <div className="ai-wrap">
            <div className="ai-hero">
              <div>
                <h1>Turn your documents<br />into <em>answers.</em></h1>
                <p>Select one or more documents from your library and get summaries, insights, or detailed explanations powered by AI.</p>
              </div>
              <Art src="/ask-art.png" />
            </div>
            <SelectCard docs={ready} value={sel} onChange={change} hint={hint} count subtitle="Choose one or more documents from your library" />
            {ready.length === 0 && <p className="ai-empty">No documents are ready yet. <button className="ax-lnk" onClick={() => go("documents")}>Upload one</button> to get started.</p>}
            <FeatureCards items={FEATURES} onPick={pick} />
          </div>
        ) : (
          <div className="ai-wrap ai-chat">
            <div className="ai-chat-top">
              <SelectCard docs={ready} value={sel} onChange={change} hint={hint} count className="compact" />
              <button className="btn" onClick={() => { setMsgs([]); setHint(""); }}><Icon name="refresh" size={15} />New conversation</button>
            </div>
            <div className="thread ai-thread">
              {msgs.map((m, i) => m.role === "q"
                ? <div key={i} className="bubble q">{m.text}</div>
                : m.error ? <div key={i} className="bubble a err">{m.answer}</div>
                  : <Answer key={i} m={m} onSource={onSource} onFollow={send} />)}
              {busy && <div className="bubble a"><span className="dots"><i /><i /><i /></span> Analysing the documents…</div>}
              <div ref={end} />
            </div>
          </div>
        )}
      </div>
      <AskBar value={q} onChange={(v) => { setQ(v); if (hint) setHint(""); }} onSend={() => send()} busy={busy} placeholder="Ask a question about your selected document(s)…" />
    </div>
  );
}
