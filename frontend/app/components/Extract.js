"use client";
import { useState } from "react";
import { Badge, Card, DocSelect, Empty, post } from "./ui";

export default function Extract({ ready, sel, go }) {
  const [id, setId] = useState("");
  const [mode, setMode] = useState("invoice");
  const [custom, setCustom] = useState("");
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);
  const [raw, setRaw] = useState(false);
  const target = id || sel[0] || ready[0]?.id;

  const run = async () => {
    setBusy(true); setRes(null);
    const schema_ = mode === "custom" && custom.trim() ? Object.fromEntries(custom.split(",").map((f) => [f.trim(), "string"]).filter(([k]) => k)) : null;
    try { setRes(await post("/extract", { doc_id: target, schema_, mode: mode === "auto" ? "auto" : "invoice" })); } catch (e) { setRes({ error: e.message }); }
    setBusy(false);
  };
  if (!ready.length) return <Empty icon="list" title="No documents ready" text="Upload an invoice or form on the Dashboard — it will appear here automatically.">
    <button className="btn primary" onClick={() => go("dashboard")}>Go to Dashboard</button></Empty>;
  const fmt = (v) => (v === null || v === undefined || v === "" ? <span className="muted">—</span> : typeof v === "object" ? JSON.stringify(v) : String(v));
  return (
    <div className="grid-2">
      <Card title="Structured extraction">
        <p className="muted">The model reads the document, reasons about each value, resolves conflicts and verifies the arithmetic before returning validated JSON.</p>
        <label className="lbl">Document</label>
        <DocSelect docs={ready} value={target} onChange={setId} />
        <label className="lbl">What to extract</label>
        <div className="seg">
          {[["invoice", "Invoice"], ["auto", "Auto-detect"], ["custom", "Custom fields"]].map(([k, l]) => <button key={k} className={mode === k ? "on" : ""} onClick={() => setMode(k)}>{l}</button>)}
        </div>
        {mode === "auto" && <p className="muted" style={{ marginTop: 8 }}>The model decides what the document is and which fields matter.</p>}
        {mode === "custom" && <input className="input" style={{ marginTop: 10 }} placeholder="patient_name, policy_number, …" value={custom} onChange={(e) => setCustom(e.target.value)} />}
        <button className="btn primary wide" disabled={!target || busy || (mode === "custom" && !custom.trim())} onClick={run}>{busy ? "Reasoning & extracting…" : "Extract data"}</button>
      </Card>
      <Card title="Result" action={res?.data && <button className="btn ghost" onClick={() => setRaw(!raw)}>{raw ? "Table view" : "JSON view"}</button>}>
        {!res && <Empty icon="list" title="No result yet" text="Run an extraction to see fields here." />}
        {res?.error && <p className="warn">{res.error}</p>}
        {res?.data && (
          <>
            <div className="chips"><Badge tone={res.valid ? "ok" : "bad"}>{res.valid ? "Valid" : "Needs review"}</Badge><Badge>{res.method}</Badge>{res.document_type && <Badge tone="b">{res.document_type}</Badge>}</div>
            {res.errors.map((e, i) => <p key={i} className="warn">• {e}</p>)}
            {res.notes && <p className="hint">{res.notes}</p>}
            {res.reasoning?.length > 0 && <details className="reason" open><summary>Model reasoning ({res.reasoning.length} steps)</summary><ol>{res.reasoning.map((s, i) => <li key={i}>{s}</li>)}</ol></details>}
            {raw ? <pre>{JSON.stringify(res.data, null, 2)}</pre> : (
              <table className="tbl kv"><tbody>{Object.entries(res.data).map(([k, v]) => (
                <tr key={k}><th>{k.replace(/_/g, " ")}</th><td>{k === "line_items" && Array.isArray(v) && v.length ? (
                  <table className="tbl mini"><tbody>{v.map((li, i) => <tr key={i}><td>{li.description}</td><td>{li.quantity}</td><td>{li.amount}</td></tr>)}</tbody></table>) : fmt(v)}
                  {res.field_confidence?.[k] !== undefined && <small>confidence {Math.round(res.field_confidence[k] * 100)}%{res.field_pages?.[k] ? ` · page ${res.field_pages[k]}` : ""}</small>}</td></tr>
              ))}</tbody></table>
            )}
          </>
        )}
      </Card>
    </div>
  );
}
