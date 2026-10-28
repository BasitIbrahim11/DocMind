"use client";
import { useEffect, useRef, useState } from "react";

let csrfToken = "";
let onUnauthorized = null;
export const setCsrf = (t) => { csrfToken = t || ""; };
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn; };

const detail = (body, fallback) => {
  const d = body && body.detail;
  if (Array.isArray(d)) return d.map((x) => x.msg).join("; ") || fallback; // validation errors arrive as a list
  return d || fallback;
};

export const api = async (path, opts = {}) => {
  const method = (opts.method || "GET").toUpperCase();
  const headers = { ...(opts.headers || {}) };
  if (method !== "GET" && method !== "HEAD") { headers["X-CSRF-Token"] = csrfToken; headers["X-Requested-With"] = "docmind"; }
  const r = await fetch("/api" + path, { ...opts, headers, credentials: "same-origin" });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) {
    // only a dead session sends the user back to sign-in; a wrong password is also a 401 and must not
    if (r.status === 401 && body.detail === "Not signed in") onUnauthorized?.();
    throw new Error(detail(body, r.statusText));
  }
  return body;
};
export const post = (path, body) =>
  api(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export const put = (path, body) =>
  api(path, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

// Upload with real-time progress (fetch cannot report upload progress).
export const uploadFile = (file, onProgress) =>
  new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open("POST", "/api/documents");
    x.setRequestHeader("X-CSRF-Token", csrfToken);
    x.setRequestHeader("X-Requested-With", "docmind");
    x.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    x.onload = () => {
      let body = {};
      try { body = JSON.parse(x.responseText); } catch {}
      if (x.status === 401 && body.detail === "Not signed in") onUnauthorized?.();
      x.status >= 200 && x.status < 300 ? resolve(body) : reject(new Error(detail(body, x.statusText || "Upload failed")));
    };
    x.onerror = () => reject(new Error("Network error — is the backend running?"));
    const fd = new FormData();
    fd.append("file", file);
    x.send(fd);
  });

export const fmtSize = (b) => (!b ? "" : b > 1048576 ? (b / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(b / 1024)) + " KB");

const P = {
  home: "M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M9 22V12h6v10",
  insights: "M12 3l2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z",
  chat: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z",
  file: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z M14 2v6h6",
  chart: "M18 20V10 M12 20V4 M6 20v-6",
  list: "M8 6h13 M8 12h13 M8 18h13 M3 6h.01 M3 12h.01 M3 18h.01",
  compare: "M16 3h5v5 M4 20L21 3 M21 16v5h-5 M15 15l6 6 M4 4l5 5",
  upload: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4 M17 8l-5-5-5 5 M12 3v12",
  trash: "M3 6h18 M8 6V4h8v2 M19 6l-1 14H6L5 6",
  x: "M18 6L6 18 M6 6l12 12",
  send: "M22 2L11 13 M22 2l-7 20-4-9-9-4z",
  eye: "M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6",
  settings: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
  refresh: "M23 4v6h-6 M1 20v-6h6 M3.5 9a9 9 0 0 1 14.9-3.4L23 10 M1 14l4.6 4.4A9 9 0 0 0 20.5 15",
  user: "M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  logout: "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4 M16 17l5-5-5-5 M21 12H9",
  mail: "M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z M22 7l-10 6L2 7",
  lock: "M5 11h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2z M7 11V7a5 5 0 0 1 10 0v4",
  eyeoff: "M17.9 17.9A10.9 10.9 0 0 1 12 20C5 20 1 12 1 12a18.5 18.5 0 0 1 5.1-5.9 M9.9 4.2A9.1 9.1 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.2 3.2 M14.1 14.1a3 3 0 1 1-4.2-4.2 M1 1l22 22",
  arrow: "M5 12h14 M13 6l6 6-6 6",
  check: "M20 6L9 17l-5-5",
  back: "M19 12H5 M11 6l-6 6 6 6",
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z M21 21l-4.3-4.3",
  bell: "M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9 M13.7 21a2 2 0 0 1-3.4 0",
  chevron: "M6 9l6 6 6-6",
  grid: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  dots: "M5 12h.01 M12 12h.01 M19 12h.01",
  up: "M12 19V5 M5 12l7-7 7 7",
  plus: "M12 5v14 M5 12h14",
  minus: "M5 12h14",
  clip: "M21.4 11.1l-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5",
  filter: "M22 3H2l8 9.5V19l4 2v-8.5z",
  cloud: "M20 16.6A5 5 0 0 0 18 7h-1.3A8 8 0 1 0 4 15.3 M12 12v9 M8 16l4-4 4 4",
  corner: "M7 17L17 7 M8 7h9v9",
  shield: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z M9 12l2 2 4-4",
  table: "M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M3 10h18 M10 10v11",
  image: "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z M8.5 10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z M21 15l-5-5L5 21",
};

export function Icon({ name, size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round"><path d={P[name]} /></svg>
  );
}

export const Badge = ({ tone = "", children }) => <span className={"badge " + tone}>{children}</span>;
export const Spinner = ({ label }) => <div className="spin"><i />{label}</div>;
export const Empty = ({ icon = "file", title, text, children }) => (
  <div className="empty"><div className="empty-ic"><Icon name={icon} size={26} /></div><h3>{title}</h3><p>{text}</p>{children}</div>
);
export const Card = ({ title, action, children, className = "" }) => (
  <section className={"card " + className}>
    {(title || action) && <header><h2>{title}</h2>{action}</header>}
    {children}
  </section>
);
export const DocSelect = ({ docs, value, onChange }) => (
  <select className="select" value={value || ""} onChange={(e) => onChange(e.target.value)}>
    {docs.length === 0 && <option value="">No ready documents</option>}
    {docs.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
  </select>
);

// A dropdown with checkboxes for choosing several ready documents at once.
export function MultiDocSelect({ docs, value, onChange, label = "", id = "msel", placeholder = "Select document…" }) {
  const [open, setOpen] = useState(false);
  const ref = useRef();
  useEffect(() => {
    if (!open) return;
    const h = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const k = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", h); document.addEventListener("keydown", k);
    return () => { document.removeEventListener("mousedown", h); document.removeEventListener("keydown", k); };
  }, [open]);
  const toggle = (docId) => onChange(value.includes(docId) ? value.filter((x) => x !== docId) : [...value, docId]);
  const pick = (docId) => { toggle(docId); setOpen(false); }; // the list closes as soon as a document is chosen
  const chosen = docs.filter((d) => value.includes(d.id));
  const summary = chosen.length === 0 ? placeholder : chosen.length === 1 ? chosen[0].name : `${chosen.length} documents selected`;
  return (
    <div className="msel" ref={ref}>
      {label && <label className="msel-lbl" htmlFor={id}>{label}</label>}
      <button type="button" id={id} className={"select msel-btn" + (chosen.length ? " has" : "")} aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="clip" size={18} /><span>{summary}</span><Icon name="chevron" size={16} />
      </button>
      {open && (
        <div className="msel-pop" role="listbox" aria-multiselectable="true">
          <div className="msel-act">
            <button type="button" onClick={() => { onChange(docs.map((d) => d.id)); setOpen(false); }} disabled={value.length === docs.length}>Select all</button>
            <button type="button" onClick={() => { onChange([]); setOpen(false); }} disabled={!value.length}>Clear</button>
          </div>
          {docs.length === 0 && <p className="muted msel-empty">No ready documents</p>}
          {docs.map((d) => (
            <label key={d.id} role="option" aria-selected={value.includes(d.id)}>
              <input type="checkbox" checked={value.includes(d.id)} onChange={() => pick(d.id)} /><span title={d.name}>{d.name}</span>
            </label>
          ))}
        </div>
      )}
      {chosen.length > 1 && <div className="msel-chips">{chosen.map((d) => (
        <span key={d.id} className="chip">{d.name}<button type="button" aria-label={`Remove ${d.name}`} onClick={() => toggle(d.id)}><Icon name="x" size={12} /></button></span>
      ))}</div>}
    </div>
  );
}
