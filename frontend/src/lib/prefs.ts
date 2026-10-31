import type { ActivityEvent, Prefs } from "./types";

// Mirrors backend/app/prefs.py DEFAULTS
export const DEFAULT_PREFS: Prefs = {
  landing: "dashboard", doc_view: "grid", language: "en", theme: "light", show_activity: true, remember_selection: true, links_new_tab: false,
  ai_summaries: true, followups: true, visual_ai: true, auto_detect: true, citation_style: "inline", answer_mode: "balanced", detail: 1,
  store_history: true, save_chat: true, previews: true, auto_delete_days: 0, accent: "indigo", density: "default",
  n_analysis: true, n_extraction: true, n_digest: true, n_security: true, n_product: true,
};

/** accent -> [swatch hex, HSL triple used by the --primary token] */
export const ACCENTS: Record<string, [string, string]> = {
  indigo: ["#5b5bf0", "240 83% 63%"], blue: ["#3b82f6", "217 91% 60%"], green: ["#22a06b", "153 65% 38%"],
  orange: ["#f0752e", "22 87% 56%"], pink: ["#ec4899", "330 81% 60%"], lavender: ["#a78bfa", "255 92% 76%"],
};

/** Applies appearance preferences to <html>: theme class, accent colour, density. */
export function applyAppearance(p: Prefs) {
  const root = document.documentElement;
  const hsl = (ACCENTS[p.accent] || ACCENTS.indigo)[1];
  root.style.setProperty("--primary", hsl);
  root.style.setProperty("--ring", hsl);
  root.dataset.density = p.density;
  root.classList.toggle("dark", p.theme === "dark");
  root.style.colorScheme = p.theme;
}

// Which activity kinds each notification switch controls (the bell and the dashboard feed)
const NOTIFY: Record<string, string[]> = { analysis: ["indexed", "summary", "tables", "figures", "privacy", "timeline"], extraction: ["extract"] };
export function visibleEvent(e: ActivityEvent, p: Prefs): boolean {
  if (NOTIFY.analysis.includes(e.kind)) return p.n_analysis;
  if (NOTIFY.extraction.includes(e.kind)) return p.n_extraction;
  if (e.kind === "security") return p.n_security;
  return true;
}
