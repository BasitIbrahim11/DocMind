"use client";
import { Icon, MultiDocSelect } from "./ui";

// "Select document(s)" card shared by Ask & Reason and Visual Intelligence.
export function SelectCard({ docs, value, onChange, hint, subtitle, count, className = "" }) {
  return (
    <section className={"ai-sel " + className}>
      <div className="ai-sel-h">
        <i><Icon name="file" size={20} /></i>
        <div><h2>Select document(s)</h2>{subtitle && <p>{subtitle}</p>}</div>
        {count && <span className="ai-count" aria-live="polite">{value.length} selected</span>}
      </div>
      <MultiDocSelect docs={docs} value={value} onChange={onChange} placeholder={docs.length ? "Select document…" : "No documents ready yet"} />
      {hint && <p className="ai-hint" role="alert">{hint}</p>}
    </section>
  );
}

// Three tiles under the hero; each one can start something (`onPick`).
export function FeatureCards({ items, onPick }) {
  return (
    <div className="ai-feats">
      {items.map(([ic, color, title, text]) => (
        <button key={title} className="ai-feat" onClick={() => onPick?.(title)} style={{ "--fc": color }}>
          <i><Icon name={ic} size={24} /></i>
          <div><b>{title}</b><span>{text}</span></div>
        </button>
      ))}
    </div>
  );
}

// The question bar pinned to the bottom of the page.
export function AskBar({ value, onChange, onSend, busy, placeholder }) {
  return (
    <form className="ai-bar" onSubmit={(e) => { e.preventDefault(); onSend(); }}>
      <div className="ai-in"><Icon name="insights" size={20} />
        <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} maxLength={4000} />
      </div>
      <button className="ai-ask" disabled={busy || !value.trim()}><Icon name="send" size={17} />{busy ? "Thinking…" : "Ask"}</button>
    </form>
  );
}

export const Art = ({ src, className = "" }) => <img className={"ai-art " + className} src={src} alt="" aria-hidden="true" draggable="false" />;
