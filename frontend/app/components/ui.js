"use client";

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
