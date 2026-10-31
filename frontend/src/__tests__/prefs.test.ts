import { describe, expect, it } from "vitest";
import { ACCENTS, applyAppearance, DEFAULT_PREFS, visibleEvent } from "@/lib/prefs";

describe("preferences", () => {
  it("applies theme, accent and density to the document root", () => {
    applyAppearance({ ...DEFAULT_PREFS, theme: "light", accent: "green", density: "compact" });
    const root = document.documentElement;
    expect(root.classList.contains("dark")).toBe(false);
    expect(root.style.getPropertyValue("--primary")).toBe(ACCENTS.green[1]);
    expect(root.dataset.density).toBe("compact");
    applyAppearance({ ...DEFAULT_PREFS, accent: "nonexistent" });
    expect(DEFAULT_PREFS.theme).toBe("dark"); // dark is the default theme
    expect(root.classList.contains("dark")).toBe(true);
    expect(root.style.getPropertyValue("--primary")).toBe(ACCENTS.indigo[1]); // unknown accents fall back
  });
  it("filters notifications by the switches in Settings", () => {
    const ev = (kind: string) => ({ id: 1, kind, title: "t", detail: "", ts: 0 });
    const off = { ...DEFAULT_PREFS, n_analysis: false, n_extraction: false, n_security: false };
    expect(visibleEvent(ev("indexed"), off)).toBe(false);
    expect(visibleEvent(ev("privacy"), off)).toBe(false);
    expect(visibleEvent(ev("extract"), off)).toBe(false);
    expect(visibleEvent(ev("security"), off)).toBe(false);
    expect(visibleEvent(ev("ask"), off)).toBe(true);
    expect(visibleEvent(ev("indexed"), DEFAULT_PREFS)).toBe(true);
  });
});
