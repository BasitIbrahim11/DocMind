"use client";
import { useEffect, useRef, useState } from "react";
import { Answer } from "./Ask";
import { viewDoc } from "./Dashboard";
import { usePrefs } from "./prefs";
import { fmtSize, Icon, post } from "./ui";

const MODES = [["invoice", "Invoice"], ["auto", "Auto-detect"], ["custom", "Custom fields"]];
const SAMPLE = ['{', '  "invoice_number": "INV-2024-001",', '  "vendor": "ACME Solutions",', '  "date": "2024-01-15",', '  "total_amount": 1299.00,', '  "currency": "USD",', '  "due_date": "2024-02-14"', '}'];

const label = (k) => k.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
const iconFor = (k) => /date|due|issued/.test(k) ? "calendar" : /currency/.test(k) ? "coin" : /tax|vat|gst|percent|rate/.test(k) ? "percent"
  : /amount|total|price|balance|cost|fee/.test(k) ? "dollar" : /vendor|supplier|company|seller|buyer|customer|address|organi/.test(k) ? "building"
  : /number|_no$|^id$|_id$|code|ref/.test(k) ? "hash" : "file";
const money = (v, cur) => { // amounts read like "$1,299.00"
  try { return v.toLocaleString("en-US", cur && /^[A-Za-z]{3}$/.test(cur) ? { style: "currency", currency: cur.toUpperCase() } : { minimumFractionDigits: 2, maximumFractionDigits: 2 }); } catch { return String(v); }
};
const show = (v, k, cur) => (typeof v === "number" && /amount|total|price|balance|cost|fee|tax|vat|gst/.test(k || "") ? money(v, cur) : (Array.isArray(v) ? `${v.length} item${v.length === 1 ? "" : "s"}` : typeof v === "object" && v ? JSON.stringify(v) : String(v)));
const filled = (v) => v !== null && v !== undefined && v !== "" && !(Array.isArray(v) && !v.length);
const tone = (c) => (c >= 0.9 ? "hi" : c >= 0.7 ? "mid" : "lo");

// one JSON line -> coloured spans (keys, strings, numbers/literals)
function Line({ text }) {
  const m = text.match(/^(\s*)("(?:[^"\\]|\\.)*")(:\s*)(.*)$/);
  const val = (v) => {
    const t = v.match(/^("(?:[^"\\]|\\.)*")(,?)$/);
    if (t) return <><span className="js">{t[1]}</span>{t[2]}</>;
    const n = v.match(/^(-?[\d.eE+-]+|true|false|null)(,?)$/);
    return n ? <><span className="jn">{n[1]}</span>{n[2]}</> : v;
  };
  if (m) return <>{m[1]}<span className="jk">{m[2]}</span>{m[3]}{val(m[4])}</>;
  const lone = text.match(/^(\s*)(.*)$/);
  return <>{lone[1]}{val(lone[2])}</>;
}

function DocPicker({ ready, value, onChange, busy, onRun, canRun }) {
  return (
    <div className="ex-pickrow">
      <div className="ins-pick">
        <i className={/\.pdf$/i.test(ready.find((d) => d.id === value)?.name || "") ? "pdf" : ""}><Icon name="file" size={16} /></i>
        <select aria-label="Select document" disabled={!ready.length} value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">{ready.length ? "Select a document from your library…" : "No documents yet — upload one to get started"}</option>
          {ready.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
        <Icon name="chevron" size={16} />
      </div>
      <button className="ex-re" disabled={!canRun || busy} onClick={onRun}><Icon name="refresh" size={15} />{busy ? "Extracting…" : "Re-analyse"}</button>
    </div>
  );
}

const STARTERS = ["What is the total amount due?", "Who is the vendor or sender?", "When is payment due?", "Summarize the line items"];

// Free-form questions about the selected document (same grounded Q&A engine as Ask & Reason)
function DocAsk({ docId, docName }) {
  const [q, setQ] = useState("");
  const [msgs, setMsgs] = useState([]);
  const [busy, setBusy] = useState(false);
  const end = useRef();
  const on = !!docId;
  useEffect(() => { setMsgs([]); setQ(""); }, [docId]);
  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }); }, [msgs, busy]);
  const send = async (text) => {
    const question = (text ?? q).trim();
    if (!question || busy || !on) return;
    setQ(""); setBusy(true);
    const history = msgs.reduce((h, m, i) => (m.role === "a" && msgs[i - 1] ? [...h, { q: msgs[i - 1].text, a: m.answer }] : h), []);
    setMsgs((m) => [...m, { role: "q", text: question }]);
    try { const r = await post("/ask", { question, doc_ids: [docId], history }); setMsgs((m) => [...m, { role: "a", ...r }]); }
    catch (e) { setMsgs((m) => [...m, { role: "a", answer: "Error: " + e.message, error: true }]); }
    setBusy(false);
  };
  return (
    <section className="card ex-ask">
      <div className="ex-ch"><i><Icon name="chat" size={22} /></i><div><b>Ask about this document</b><small>{on ? `Ask anything about ${docName}` : "Select a document to ask questions about it"}</small></div></div>
      <div className="ex-thread">
        {msgs.length === 0 && (
          <div className="ex-starters">{STARTERS.map((t) => <button key={t} disabled={!on} onClick={() => send(t)}>{t}<Icon name="arrow" size={14} /></button>)}</div>
        )}
        {msgs.map((m, i) => m.role === "q" ? <div key={i} className="bubble q">{m.text}</div>
          : m.error ? <div key={i} className="bubble a err">{m.answer}</div>
            : <Answer key={i} m={m} onSource={(src) => viewDoc(src.doc_id, src.page, src.doc_name)} onFollow={send} />)}
        {busy && <div className="bubble a"><span className="dots"><i /><i /><i /></span> Analysing the document…</div>}
        <div ref={end} />
      </div>
      <div className="ex-composer">
        <input value={q} disabled={!on} placeholder={on ? "Ask a question about this invoice or document…" : "Select a document first"}
          onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && send()} />
        <button className="btn primary" disabled={busy || !on || !q.trim()} onClick={() => send()}><Icon name="send" size={16} />Ask</button>
      </div>
    </section>
  );
}

export default function Extract({ ready }) {
  const [target, setTarget] = useState(""); // nothing is extracted until the user picks a document
  const [mode, setMode] = useState("invoice");
  const [custom, setCustom] = useState("");
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);
  const [all, setAll] = useState(false);
  const [copied, setCopied] = useState(false);
  const exists = ready.some((d) => d.id === target);
  const customOk = mode !== "custom" || custom.trim();

  const run = async () => {
    if (!exists || !customOk) return;
    setBusy(true); setRes(null); setAll(false);
    const schema_ = mode === "custom" ? Object.fromEntries(custom.split(",").map((f) => [f.trim(), "string"]).filter(([k]) => k)) : null;
    try { setRes(await post("/extract", { doc_id: target, schema_, mode: mode === "auto" ? "auto" : "invoice" })); } catch (e) { setRes({ error: e.message }); }
    setBusy(false);
  };
  useEffect(() => { setRes(null); setAll(false); if (exists && mode !== "custom") run(); }, [target, exists]);

  const data = res?.data || null;
  const rows = data ? Object.entries(data).filter(([, v]) => filled(v)) : [];
  const conf = rows.map(([k]) => res.field_confidence?.[k]).filter((c) => typeof c === "number");
  const avg = conf.length ? Math.round((conf.reduce((a, b) => a + b, 0) / conf.length) * 100) : null;
  const doc = ready.find((d) => d.id === target);
  const ext = doc ? (doc.name.split(".").pop() || "").toUpperCase() : "";
  const fileType = /^(JPE?G|PNG|TIFF?|BMP|WEBP)$/.test(ext) ? (ext === "JPEG" ? "JPG" : ext === "TIF" ? "TIFF" : ext) : ext || "File";
  const { prefs } = usePrefs();
  const schema = !data ? null : mode === "custom" ? "Custom" : res.document_type && prefs.auto_detect ? label(String(res.document_type)) : mode === "auto" ? "Auto-detected" : "Invoice";
  const json = data ? JSON.stringify(data, null, 4) : "";
  const lines = json ? json.split("\n") : [];
  const copy = async () => { try { await navigator.clipboard.writeText(json); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch {} };
  const picker = <DocPicker ready={ready} value={exists ? target : ""} onChange={setTarget} busy={busy} onRun={run} canRun={exists && customOk} />;
  const shown = all ? rows : rows.slice(0, 9);

  return (
    <div className="stack ex">
      <section className="ex-hero">
        <div className="ex-hero-l">
          <span className="ex-tag"><Icon name="insights" size={14} />AI-Powered Extraction</span>
          <h2>Turn documents into structured data</h2>
          <p>Automatically extract key information from invoices, receipts, forms and scanned documents into validated JSON. Save time, reduce manual work, and integrate your data with confidence.</p>
          <div className="ex-sel"><i><Icon name="file" size={22} /></i><div><b>Select document</b>{picker}
            <div className="ex-modes" role="group" aria-label="What to extract">
              {MODES.map(([k, l]) => <button key={k} className={mode === k ? "on" : ""} onClick={() => setMode(k)}>{l}</button>)}
            </div>
            {mode === "custom" && <input className="input ex-custom" placeholder="patient_name, policy_number, …  (then press Re-analyse)" value={custom} onChange={(e) => setCustom(e.target.value)} />}
          </div></div>
        </div>
        <div className="ex-art" aria-hidden="true">
          <div className="ex-glass" /><div className="ex-br" /><div className="ex-inv"><small>ACME Solutions</small><b>INVOICE</b><u /><u /><u /><u /><em>PDF</em><span>Invoice.pdf</span></div>
          <svg className="ex-arc" viewBox="0 0 140 60" fill="none" stroke="#8a93e8" strokeWidth="1.3" strokeDasharray="4 4"><path d="M2 55 C 40 5, 100 5, 134 40" /><path d="M128 34l8 8-10 2" strokeDasharray="0" /></svg>
          <span className="ex-chip"><Icon name="insights" size={14} />AI Extraction</span>
          <div className="ex-json"><header><i><Icon name="code" size={14} /></i><b>Structured JSON</b><span><i />Validated</span></header>
            <pre>{SAMPLE.map((l, i) => <div key={i}><Line text={l} /></div>)}</pre></div>
        </div>
      </section>

      <div className="ex-kpis">
        <div className="ex-k"><i><Icon name="database" size={22} /></i><div><span>Fields extracted</span><b>{data ? rows.length : "–"}</b><small>From this document</small></div></div>
        <div className="ex-k"><i><Icon name="shield" size={22} /></i><div><span>Confidence</span><b>{avg !== null ? avg + "%" : "–"}</b><small>{data && avg === null ? "Connect a model for scores" : "Average field confidence"}</small></div></div>
        <div className="ex-k"><i><Icon name="file" size={22} /></i><div><span>Schemas</span><b className="sm">{schema || "–"}</b><small>{schema ? `${rows.length} field${rows.length === 1 ? "" : "s"} mapped` : "Matched to the selected document"}</small></div></div>
        <div className="ex-k"><i><Icon name="file" size={22} /></i><div><span>Supported types</span><b className="sm">{exists ? fileType : "–"}</b><small>{exists ? [doc.num_pages ? `${doc.num_pages} page${doc.num_pages === 1 ? "" : "s"}` : "", fmtSize(doc.size)].filter(Boolean).join(" · ") || "Selected document" : "Type of the selected document"}</small></div></div>
      </div>

      <div className="ex-main">
        <div className="stack">
          <section className="card ex-jsoncard">
            <header><span className="ins-ct"><i><Icon name="list" size={16} /></i>Extracted JSON <em>(Preview)</em></span>
              <button className="ex-copy" disabled={!json} onClick={copy}><Icon name="code" size={14} />{copied ? "Copied" : "Copy JSON"}</button></header>
            <div className="ex-code">
              {json ? (
                <>
                  <button className="ex-cp" aria-label="Copy JSON" onClick={copy}><Icon name="copy" size={16} /></button>
                  <pre>{lines.map((l, i) => <div key={i}><span className="ln">{i + 1}</span><span><Line text={l} /></span></div>)}</pre>
                </>
              ) : (
                <div className="ex-codeph">{busy ? <span className="spin"><i />Extracting…</span> : <><Icon name="code" size={26} /><b>{exists ? "No data extracted" : "Select a document to preview its extracted JSON"}</b></>}</div>
              )}
            </div>
          </section>
          <DocAsk docId={exists ? target : ""} docName={doc?.name} />
        </div>

        <section className="card ex-fields">
          <div className="ex-ch"><i><Icon name="list" size={22} /></i><div><b>Extracted fields</b><small>Key information identified in your document</small></div></div>
          {res?.error && <p className="warn">{res.error}</p>}
          {data ? (
            <>
              {(res.errors?.length > 0 || res.notes) && (
                <div className="ins-note">{res.errors?.length > 0 ? <><i>!</i><span>{res.errors.join(" · ")}</span></> : <><i>!</i><span>{res.notes}</span></>}</div>
              )}
              {rows.length === 0 ? <p className="muted">No fields could be extracted from this document.</p> : (
                <ul className="ex-rows">{shown.map(([k, v]) => {
                  const c = res.field_confidence?.[k];
                  return (
                    <li key={k}><i><Icon name={iconFor(k)} size={16} /></i><span>{label(k)}</span><b title={show(v, k, data.currency)}>{show(v, k, data.currency)}</b>
                      {typeof c === "number" && <em className={tone(c)}><u />{Math.round(c * 100)}%</em>}</li>
                  );
                })}</ul>
              )}
              {rows.length > 9 && <button className="ex-all" onClick={() => setAll(!all)}><Icon name={all ? "minus" : "plus"} size={15} />{all ? "Show fewer fields" : `View all extracted fields (${rows.length})`}<Icon name="arrow" size={14} /></button>}
              {res.reasoning?.length > 0 && <details className="reason"><summary>Model reasoning ({res.reasoning.length} steps)</summary><ol>{res.reasoning.map((t, i) => <li key={i}>{t}</li>)}</ol></details>}
            </>
          ) : (
            <ul className="ex-rows ph">{[0, 1, 2, 3, 4, 5, 6, 7, 8].map((n) => <li key={n}><i /><span><u /></span><b><u /></b></li>)}</ul>
          )}
        </section>
      </div>
    </div>
  );
}
