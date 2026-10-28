"use client";
import { useEffect, useRef, useState } from "react";
import { ago } from "./Dashboard";
import { Icon } from "./ui";

function useOutside(ref, onOut, on) {
  useEffect(() => {
    if (!on) return;
    const h = (e) => { if (!ref.current?.contains(e.target)) onOut(); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [on]); // eslint-disable-line react-hooks/exhaustive-deps
}

// Search documents by name, or send the text to "Ask & Reason" as a question. Ctrl/⌘+K focuses it.
export function Search({ docs, onOpenDoc, onAsk }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const ref = useRef(), input = useRef();
  useOutside(ref, () => setOpen(false), open);
  useEffect(() => {
    const h = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); input.current?.focus(); setOpen(true); } };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);
  const text = q.trim();
  const hits = text ? docs.filter((d) => d.name.toLowerCase().includes(text.toLowerCase())).slice(0, 5) : [];
  const ask = () => { if (text) { onAsk(text); setQ(""); setOpen(false); input.current?.blur(); } };
  return (
    <div className="tsearch" ref={ref}>
      <Icon name="search" size={18} />
      <input ref={input} value={q} placeholder="Search documents, topics, or ask a question…" aria-label="Search documents or ask a question"
        onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)}
        onKeyDown={(e) => { if (e.key === "Enter") ask(); if (e.key === "Escape") { setOpen(false); input.current.blur(); } }} />
      <kbd><span>Ctrl</span><span>K</span></kbd>
      {open && text && (
        <div className="tpop tsr" role="listbox">
          {hits.map((d) => (
            <button key={d.id} role="option" onClick={() => { onOpenDoc(d); setQ(""); setOpen(false); }}><Icon name="file" size={16} /><span>{d.name}</span><small>Open</small></button>
          ))}
          <button role="option" onClick={ask}><Icon name="chat" size={16} /><span>Ask: “{text}”</span><small>Enter</small></button>
        </div>
      )}
    </div>
  );
}

export function Bell({ events, userId, active }) {
  const key = "docmind.seen." + userId;
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(0);
  const ref = useRef();
  useEffect(() => { try { setSeen(Number(localStorage.getItem(key)) || 0); } catch {} }, [key]);
  useOutside(ref, () => setOpen(false), open);
  const unread = events.filter((e) => e.ts > seen).length;
  const toggle = () => {
    setOpen(!open);
    if (!open && events.length) { const n = events[0].ts; setSeen(n); try { localStorage.setItem(key, String(n)); } catch {} }
  };
  return (
    <div className="tbell" ref={ref}>
      <button className="tib" onClick={toggle} aria-label={`Notifications${unread ? `, ${unread} new` : ""}`} aria-expanded={open}>
        <Icon name="bell" size={22} />{unread > 0 && <span className="badge-n">{unread > 9 ? "9+" : unread}</span>}{active && <span className="spinr" />}
      </button>
      {open && (
        <div className="tpop tnot">
          <h4>Notifications</h4>
          {events.length === 0 ? <p className="muted">You're all caught up.</p> : events.slice(0, 8).map((e) => (
            <div key={e.id} className="ni"><b>{e.title}</b><small>{e.detail}</small><time>{ago(e.ts)}</time></div>
          ))}
        </div>
      )}
    </div>
  );
}

export function UserMenu({ user, onAccount, onSettings, onSignOut }) {
  const [open, setOpen] = useState(false);
  const ref = useRef();
  useOutside(ref, () => setOpen(false), open);
  const label = user.name || user.email;
  const initials = label.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join("") || "U";
  return (
    <div className="tuser" ref={ref}>
      <button className="tu-btn" onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="menu">
        <span className="av">{initials}</span><b>{label}</b><Icon name="chevron" size={16} />
      </button>
      {open && (
        <div className="tpop tum" role="menu">
          <div className="tum-h"><b>{label}</b><small>{user.email}</small></div>
          <button role="menuitem" onClick={() => { setOpen(false); onAccount(); }}><Icon name="user" size={16} />Account</button>
          {user.role === "admin" && <button role="menuitem" onClick={() => { setOpen(false); onSettings(); }}><Icon name="settings" size={16} />Settings</button>}
          <button role="menuitem" onClick={() => { setOpen(false); onSignOut(); }}><Icon name="logout" size={16} />Sign out</button>
        </div>
      )}
    </div>
  );
}
