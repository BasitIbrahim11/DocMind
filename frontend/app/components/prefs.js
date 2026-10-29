"use client";
import { createContext, useContext } from "react";

// Mirrors backend/app/prefs.py DEFAULTS
export const DEFAULTS = {
  landing: "dashboard", doc_view: "grid", language: "en", theme: "light",
  show_activity: true, remember_selection: true, links_new_tab: false,
  ai_summaries: true, followups: true, visual_ai: true, auto_detect: true,
  citation_style: "inline", answer_mode: "balanced", detail: 1,
  store_history: true, save_chat: true, previews: true, auto_delete_days: 0,
  accent: "indigo", density: "default",
  n_analysis: true, n_extraction: true, n_digest: true, n_security: true, n_product: true,
};

// [swatch, accent, accent-2, soft tint]
export const ACCENTS = {
  indigo: ["#5b5bf0", "#7c6cf6", "#eceafe"], blue: ["#3b82f6", "#60a5fa", "#e3eeff"], green: ["#22a06b", "#34d399", "#e0f5ea"],
  orange: ["#f0752e", "#fb923c", "#feeadb"], pink: ["#ec4899", "#f472b6", "#fde4f1"], lavender: ["#a78bfa", "#c4b5fd", "#f0ebff"],
};

export const PrefsContext = createContext({ prefs: DEFAULTS, uid: 0, setPrefs: async () => {} });
export const usePrefs = () => useContext(PrefsContext);

// Applies appearance preferences to the document root (accent colour, density, compact mode)
export function applyAppearance(p) {
  const root = document.documentElement;
  const [a, b, soft] = ACCENTS[p.accent] || ACCENTS.indigo;
  root.style.setProperty("--pri", a); root.style.setProperty("--pri2", b); root.style.setProperty("--priS", soft);
  root.dataset.density = p.density;
  root.dataset.theme = p.theme;
  root.style.colorScheme = p.theme === "dark" ? "dark" : "light";
}

// Which activity kinds each notification switch controls (the bell and the dashboard feed)
export const NOTIFY = { analysis: ["indexed", "summary", "tables", "figures"], extraction: ["extract"] };
export function visibleEvent(e, p) {
  if (NOTIFY.analysis.includes(e.kind)) return p.n_analysis;
  if (NOTIFY.extraction.includes(e.kind)) return p.n_extraction;
  if (e.kind === "security") return p.n_security;
  return true;
}
