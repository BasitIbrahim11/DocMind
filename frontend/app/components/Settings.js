"use client";
import { useEffect, useState } from "react";
import { api, Badge, Card, put, post } from "./ui";

export default function Settings({ status, onSaved }) {
  const [s, setS] = useState(null);
  const [form, setForm] = useState({});
  const [models, setModels] = useState([]);
  const [test, setTest] = useState(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = () => api("/settings").then((d) => { setS(d); setForm({ llm_base_url: d.llm_base_url, llm_model: d.llm_model, llm_api_key: "", llm_vision: d.llm_vision, llm_disable: d.llm_disable, min_evidence: d.min_evidence, max_upload_mb: d.max_upload_mb }); });
  useEffect(() => { load(); }, []);
  const set = (k, v) => { setForm((f) => ({ ...f, [k]: v })); setSaved(false); };

  const probe = async () => {
    setBusy(true);
    const r = await post("/settings/test", { base_url: form.llm_base_url, api_key: form.llm_api_key || null }).catch((e) => ({ ok: false, error: e.message, models: [] }));
    setTest(r); setModels(r.models || []);
    if (r.ok && r.models.length && !r.models.includes(form.llm_model)) set("llm_model", (r.models.find((m) => /vl/i.test(m)) || r.models[0]));
    setBusy(false);
  };
  const save = async () => {
    setBusy(true);
    try { await put("/settings", form); await load(); setSaved(true); onSaved?.(); } catch (e) { alert(e.message); }
    setBusy(false);
  };
  if (!s) return <p className="muted">Loading settings…</p>;
  return (
    <div className="grid-2">
      <div className="stack">
        <Card title="AI model" action={s.llm_connected ? <Badge tone="ok">Connected · {s.llm_active_model}</Badge> : <Badge tone="warn">Not connected</Badge>}>
          <p className="muted">DocMind works with any OpenAI-compatible server — Ollama, vLLM, LM Studio, llama.cpp or a cloud API. A vision-capable model such as Qwen3-VL enables chart reading and deep reasoning.</p>
          <label className="lbl">Endpoint URL</label>
          <input className="input" placeholder="http://localhost:11434/v1  (leave empty to auto-detect Ollama)" value={form.llm_base_url} onChange={(e) => set("llm_base_url", e.target.value)} />
          <label className="lbl">API key {s.llm_api_key_set && <Badge>saved</Badge>}</label>
          <input className="input" type="password" placeholder={s.llm_api_key_set ? "•••••••• (leave blank to keep)" : "Optional"} value={form.llm_api_key} onChange={(e) => set("llm_api_key", e.target.value)} />
          <label className="lbl">Model</label>
          {models.length > 0 ? (
            <select className="select" value={form.llm_model} onChange={(e) => set("llm_model", e.target.value)}>{models.map((m) => <option key={m}>{m}</option>)}</select>
          ) : <input className="input" placeholder="qwen3-vl:8b" value={form.llm_model} onChange={(e) => set("llm_model", e.target.value)} />}
          <div className="row">
            <button className="btn" disabled={busy} onClick={probe}>Test connection</button>
          </div>
          {test && (test.ok ? <div className="note">Connected to {test.base_url} — {test.models.length} model(s) found. Pick one above.</div>
            : <p className="warn" style={{ marginTop: 8 }}>Could not connect to {test.base_url}: {test.error}</p>)}
          <p className="hint">Quick start: install <code>ollama</code>, run <code>ollama pull qwen3-vl:8b</code>, then press “Test connection”.</p>
        </Card>
      </div>
      <div className="stack">
        <Card title="Behaviour">
          <label className="check"><input type="checkbox" checked={!form.llm_disable} onChange={(e) => set("llm_disable", !e.target.checked)} /> Use AI model for reasoning</label>
          <label className="check"><input type="checkbox" checked={form.llm_vision} onChange={(e) => set("llm_vision", e.target.checked)} /> Send page and chart images to the model (vision)</label>
          <label className="lbl">Evidence threshold — {Number(form.min_evidence).toFixed(2)}</label>
          <input type="range" min="0" max="0.6" step="0.02" value={form.min_evidence} onChange={(e) => set("min_evidence", parseFloat(e.target.value))} style={{ width: "100%" }} />
          <small>Used only without a model: higher values make DocMind refuse more often.</small>
          <label className="lbl">Max upload size (MB)</label>
          <input className="input" type="number" min="1" max="2000" value={form.max_upload_mb} onChange={(e) => set("max_upload_mb", parseInt(e.target.value || "100", 10))} />
          <button className="btn primary wide" disabled={busy} onClick={save}>{saved ? "Saved ✓" : "Save settings"}</button>
        </Card>
        <Card title="System">
          <ul className="engine">
            <li><span>OCR engine</span><Badge tone={status?.ocr && status.ocr !== "none" ? "ok" : "warn"}>{status?.ocr || "—"}</Badge></li>
            <li><span>Vector search</span><Badge tone="ok">{status?.vector_backend || "—"}</Badge></li>
            <li><span>Embeddings</span><Badge>{s.embeddings}</Badge></li>
            <li><span>Data folder</span><small>{s.data_dir}</small></li>
          </ul>
        </Card>
      </div>
    </div>
  );
}
