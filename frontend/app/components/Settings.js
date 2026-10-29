"use client";
import { useEffect, useState } from "react";
import { api, Badge, Icon, post, put } from "./ui";
import { ACCENTS, DEFAULTS, usePrefs } from "./prefs";

const Switch = ({ on, onChange, label }) => (
  <button type="button" role="switch" aria-checked={on} aria-label={label} className={"st-sw" + (on ? " on" : "")} onClick={() => onChange(!on)}><i /></button>
);
const Row = ({ title, desc, children }) => (
  <div className="st-row"><div><b>{title}</b><small>{desc}</small></div><div className="st-ctl">{children}</div></div>
);
const Head = ({ icon, title, sub, tone = "", children }) => (
  <header className="st-h"><i className={tone}><Icon name={icon} size={22} /></i><div><h2>{title}</h2><p>{sub}</p></div>{children}</header>
);
function Seg({ value, options, onChange }) {
  return (
    <div className="st-seg" role="group">
      {options.map(([v, label, icon]) => (
        <button key={v} type="button" className={value === v ? "on" : ""} aria-pressed={value === v} onClick={() => onChange(v)}><Icon name={icon} size={16} />{label}</button>
      ))}
    </div>
  );
}
function Sel({ icon, value, options, onChange, label }) {
  return (
    <label className="st-sel">
      <Icon name={icon} size={17} />
      <select aria-label={label} value={String(value)} onChange={(e) => onChange(options.find(([v]) => String(v) === e.target.value)[0])}>
        {options.map(([v, l]) => <option key={v} value={String(v)}>{l}</option>)}
      </select>
      <Icon name="chevron" size={15} />
    </label>
  );
}

const LANDING = [["dashboard", "Dashboard"], ["documents", "Documents"], ["insights", "Insights"], ["ask", "Ask & Reason"], ["visuals", "Visual Intelligence"], ["extract", "Extract"], ["compare", "Compare"]];
const CITE = [["inline", "Inline page references"], ["footnote", "Footnotes"], ["hidden", "Hidden"]];
const MODES = [["concise", "Concise"], ["balanced", "Balanced"], ["analytical", "Analytical"]];
const DELETE = [[0, "Never"], [7, "After 7 days"], [30, "After 30 days"], [90, "After 90 days"], [365, "After 1 year"]];
const DENSITY = [["compact", "Compact"], ["default", "Default"], ["comfortable", "Comfortable"]];
const NOTIFS = [
  ["n_analysis", "Analysis completed", "Get notified when document analysis is ready."],
  ["n_extraction", "Extraction ready", "Get notified when data extraction is complete."],
  ["n_digest", "Weekly insights digest", "Receive a summary of your activity and insights."],
  ["n_security", "Security alerts", "Important updates about your account."],
  ["n_product", "Product updates", "Get notified about new features and improvements."],
];

// Admin only: which AI model DocMind talks to (server-wide, not a personal preference)
function ModelConnection({ status, onSaved }) {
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
  if (!s) return <section className="st-card"><p className="muted">Loading model settings…</p></section>;
  return (
    <section className="st-card" id="st-model">
      <Head icon="insights" title="AI model connection" sub="Administrators only — the model DocMind uses for everyone on this server."
        tone="b">{s.llm_connected ? <Badge tone="ok">Connected · {s.llm_active_model}</Badge> : <Badge tone="warn">Not connected</Badge>}</Head>
      <div className="st-model">
        <div>
          <label className="lbl">Endpoint URL</label>
          <input className="input" placeholder="http://localhost:11434/v1  (leave empty to auto-detect Ollama)" value={form.llm_base_url} onChange={(e) => set("llm_base_url", e.target.value)} />
          <label className="lbl">API key {s.llm_api_key_set && <Badge>saved</Badge>}</label>
          <input className="input" type="password" placeholder={s.llm_api_key_set ? "•••••••• (leave blank to keep)" : "Optional"} value={form.llm_api_key} onChange={(e) => set("llm_api_key", e.target.value)} />
          <label className="lbl">Model</label>
          {models.length > 0 ? (
            <select className="select" value={form.llm_model} onChange={(e) => set("llm_model", e.target.value)}>{models.map((m) => <option key={m}>{m}</option>)}</select>
          ) : <input className="input" placeholder="qwen3-vl:8b-instruct" value={form.llm_model} onChange={(e) => set("llm_model", e.target.value)} />}
          <div className="row"><button className="btn" disabled={busy} onClick={probe}>Test connection</button></div>
          {test && (test.ok ? <div className="note">Connected to {test.base_url} — {test.models.length} model(s) found. Pick one above.</div>
            : <p className="warn" style={{ marginTop: 8 }}>Could not connect to {test.base_url}: {test.error}</p>)}
          <p className="hint">Quick start: install <code>ollama</code>, run <code>ollama pull qwen3-vl:8b-instruct</code>, then press “Test connection”.</p>
        </div>
        <div>
          <label className="check"><input type="checkbox" checked={!form.llm_disable} onChange={(e) => set("llm_disable", !e.target.checked)} /> Use AI model for reasoning</label>
          <label className="check"><input type="checkbox" checked={form.llm_vision} onChange={(e) => set("llm_vision", e.target.checked)} /> Send page and chart images to the model (vision)</label>
          <label className="lbl">Evidence threshold — {Number(form.min_evidence).toFixed(2)}</label>
          <input type="range" min="0" max="0.6" step="0.02" value={form.min_evidence} onChange={(e) => set("min_evidence", parseFloat(e.target.value))} style={{ width: "100%" }} />
          <small>Used only without a model: higher values make DocMind refuse more often.</small>
          <label className="lbl">Max upload size (MB)</label>
          <input className="input" type="number" min="1" max="2000" value={form.max_upload_mb} onChange={(e) => set("max_upload_mb", parseInt(e.target.value || "100", 10))} />
          <button className="btn primary wide" disabled={busy} onClick={save}>{saved ? "Saved ✓" : "Save model settings"}</button>
          <ul className="engine" style={{ marginTop: 14 }}>
            <li><span>OCR engine</span><Badge tone={status?.ocr && status.ocr !== "none" ? "ok" : "warn"}>{status?.ocr || "—"}</Badge></li>
            <li><span>Vector search</span><Badge tone="ok">{status?.vector_backend || "—"}</Badge></li>
            <li><span>Embeddings</span><Badge>{s.embeddings}</Badge></li>
          </ul>
        </div>
      </div>
    </section>
  );
}

export default function Settings({ status, onSaved, admin }) {
  const { prefs: d, setPrefs } = usePrefs();
  const [state, setState] = useState("idle"); // idle | saving | saved
  // every change is applied and saved straight away; "Save changes" just re-sends everything and confirms
  const commit = async (patch) => {
    setState("saving");
    await setPrefs(patch);
    if ("auto_delete_days" in patch) onSaved?.(); // documents may have just been auto-deleted
    setState("saved"); setTimeout(() => setState("idle"), 2200);
  };
  const set = (k) => (v) => {
    if (k === "auto_delete_days" && v > 0 && !window.confirm(`Documents you uploaded more than ${v} days ago will be permanently deleted now, and older ones from then on. Continue?`)) return;
    commit({ [k]: v });
  };
  const sw = (k, label) => <Switch on={d[k]} onChange={set(k)} label={label} />;
  const reset = () => { if (window.confirm("Reset all preferences to their defaults?")) commit({ ...DEFAULTS }); };

  return (
    <div className="st">
      <div className="st-cols">
        <div className="stack">
          <section className="st-card">
            <Head icon="settings" title="Workspace preferences" sub="Customize how you use and navigate DocMind." />
            <Row title="Default landing page" desc="Choose which page to see after signing in."><Sel icon="home" label="Default landing page" value={d.landing} options={LANDING} onChange={set("landing")} /></Row>
            <Row title="Default document view" desc="Choose how documents are displayed."><Seg value={d.doc_view} onChange={set("doc_view")} options={[["grid", "Grid", "grid"], ["list", "List", "list"]]} /></Row>
            <Row title="Language" desc="Choose your preferred language."><Sel icon="globe" label="Language" value={d.language} options={[["en", "English"]]} onChange={set("language")} /></Row>
            <Row title="Theme" desc="Choose how DocMind looks on your device."><Seg value={d.theme} onChange={set("theme")} options={[["light", "Light", "sun"], ["dark", "Dark", "moon"]]} /></Row>
            <Row title="Show recent activity on dashboard" desc="Display latest document activity and insights.">{sw("show_activity", "Show recent activity on dashboard")}</Row>
            <Row title="Remember last selected document" desc="Return to your last opened document.">{sw("remember_selection", "Remember last selected document")}</Row>
            <Row title="Open links/citations in new tab" desc="Keep DocMind open when opening external links.">{sw("links_new_tab", "Open links and citations in a new tab")}</Row>
          </section>

          <section className="st-card">
            <Head icon="insights" title="AI & document experience" sub="Tailor how DocMind analyses and presents your documents." tone="p" />
            <Row title="Use AI-generated summaries" desc="Automatically generate key summaries for your documents.">{sw("ai_summaries", "Use AI-generated summaries")}</Row>
            <Row title="Suggest follow-up questions" desc="Get relevant questions after each answer.">{sw("followups", "Suggest follow-up questions")}</Row>
            <Row title="Enable visual intelligence for charts and figures" desc="Analyse and explain charts, graphs and images.">{sw("visual_ai", "Enable visual intelligence")}</Row>
            <Row title="Auto-detect document type" desc="Automatically identify document type (research paper, invoice, etc.).">{sw("auto_detect", "Auto-detect document type")}</Row>
            <Row title="Citation style" desc="Choose how sources are cited in answers."><Sel icon="quote" label="Citation style" value={d.citation_style} options={CITE} onChange={set("citation_style")} /></Row>
            <Row title="Answer mode" desc="Choose the style of AI responses."><Sel icon="file" label="Answer mode" value={d.answer_mode} options={MODES} onChange={set("answer_mode")} /></Row>
            <Row title="Response detail level" desc="Control the length and depth of AI responses.">
              <div className="st-range">
                <input type="range" min="0" max="2" step="1" value={d.detail} aria-label="Response detail level" onChange={(e) => set("detail")(Number(e.target.value))}
                  style={{ "--p": d.detail * 50 + "%" }} />
                <div><span>Concise</span><span>Balanced</span><span>Detailed</span></div>
              </div>
            </Row>
          </section>
        </div>

        <div className="stack">
          <section className="st-card">
            <Head icon="shield" title="Privacy & data" sub="Manage your data and privacy preferences." tone="g" />
            <Row title="Store document history" desc="Keep a history of your uploaded documents.">{sw("store_history", "Store document history")}</Row>
            <Row title="Save chat history" desc="Keep your conversations with AI.">{sw("save_chat", "Save chat history")}</Row>
            <Row title="Allow document previews" desc="Generate and store document previews (thumbnails).">{sw("previews", "Allow document previews")}</Row>
            <hr />
            <Row title="Auto-delete files after" desc="Automatically remove documents from your account."><Sel icon="clock" label="Auto-delete files after" value={d.auto_delete_days} options={DELETE} onChange={set("auto_delete_days")} /></Row>
            <div className="st-info"><Icon name="info" size={20} /><div><b>Your documents and data are stored securely in your account.</b><span>You can delete them at any time. These settings only affect your personal experience.</span></div></div>
          </section>

          <section className="st-card">
            <Head icon="palette" title="Appearance" sub="Personalize the look and feel of DocMind." tone="o" />
            <Row title="Accent color" desc="Choose your preferred accent color.">
              <div className="st-sw-colors" role="radiogroup" aria-label="Accent color">
                {Object.entries(ACCENTS).map(([k, [c]]) => (
                  <button key={k} type="button" role="radio" aria-checked={d.accent === k} aria-label={k} title={k} className={d.accent === k ? "on" : ""} style={{ background: c }} onClick={() => set("accent")(k)} />
                ))}
              </div>
            </Row>
            <Row title="Card density" desc="Adjust the spacing of cards and content."><Sel icon="list" label="Card density" value={d.density} options={DENSITY} onChange={set("density")} /></Row>
          </section>

        </div>
      </div>

      <section className="st-card st-notif">
        <Head icon="bell" title="Notifications" sub="Choose what you want to be notified about. Changes are saved automatically.">
          <div className="st-acts">
            <button className="st-reset" onClick={reset}><Icon name="refresh" size={15} />Reset to defaults</button>
            <button className="st-save" disabled={state === "saving"} onClick={() => commit({ ...d })}>{state === "saving" ? "Saving…" : state === "saved" ? "Saved ✓" : "Save changes"}</button>
          </div>
        </Head>
        <div className="st-nl">
          {NOTIFS.map(([k, t, sub]) => (
            <label key={k} className="st-nc"><input type="checkbox" checked={d[k]} onChange={(e) => set(k)(e.target.checked)} /><span><b>{t}</b><small>{sub}</small></span></label>
          ))}
        </div>
      </section>

      {admin && <ModelConnection status={status} onSaved={onSaved} />}
    </div>
  );
}
