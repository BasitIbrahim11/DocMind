import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const day = 86400000;
const iso = (ago: number) => new Date(Date.now() - ago).toISOString();
const doc = (id: string, name: string, created: string, extra = {}) => ({ id, name, status: "ready", created, size: 2048, num_pages: 3, stage: "Ready", progress: 1, error: null, enriching: false, ...extra });
const ws = {
  docs: [doc("a", "alpha.pdf", iso(5 * day), { num_pages: 9 }), doc("b", "bravo.pdf", iso(1000)), doc("c", "charlie.pdf", iso(40 * day), { num_pages: 1 })],
  pending: [{ tmp: "t", name: "uploading.pdf", pct: 0.4, loaded: 10, speed: 1, size: 100 }],
  sel: [], toggle: vi.fn(), setSel: vi.fn(), removeMany: vi.fn(), upload: vi.fn(), prefs: { doc_view: "list", previews: false }, setPrefs: vi.fn(), status: { max_upload_mb: 100 },
};
vi.mock("@/providers/workspace-provider", () => ({ useWorkspace: () => ws }));
vi.mock("@/components/shared/confirm", () => ({ useConfirm: () => async () => true }));
vi.mock("@/components/documents/doc-actions", () => ({ DocActions: () => null }));

import { DocumentLibrary } from "@/components/documents/library";

const names = () => within(screen.getAllByRole("rowgroup")[1]).getAllByRole("row").map((r) => within(r).getAllByRole("cell")[1].querySelector("b")!.textContent);
const header = (name: RegExp) => screen.getByRole("columnheader", { name });

describe("document library: Date added column", () => {
  it("shows when each document was added, in the viewer's time zone, with the exact moment on hover", () => {
    render(<DocumentLibrary full />);
    const row = screen.getByText("bravo.pdf").closest("tr")!;
    const t = row.querySelector("time")!;
    expect(t.getAttribute("datetime")).toBe(ws.docs[1].created);
    expect(t.textContent).toMatch(/[A-Z][a-z]{2} \d{1,2}, \d{4}\s*\d{1,2}:\d{2}\s?[AP]M/);
    expect(t.getAttribute("title")).toMatch(/just now|min ago/);
  });

  it("lists the newest first — an upload still in progress on top — and sorts by clicking the header", () => {
    render(<DocumentLibrary full />);
    expect(names()).toEqual(["uploading.pdf", "bravo.pdf", "alpha.pdf", "charlie.pdf"]);
    expect(header(/date added/i)).toHaveAttribute("aria-sort", "descending");
    fireEvent.click(screen.getByRole("button", { name: /date added/i }));
    expect(names()).toEqual(["charlie.pdf", "alpha.pdf", "bravo.pdf", "uploading.pdf"]);
    expect(header(/date added/i)).toHaveAttribute("aria-sort", "ascending");
    fireEvent.click(screen.getByRole("button", { name: /date added/i }));
    expect(names()[0]).toBe("uploading.pdf");
  });

  it("sorts by the other columns too, and only the active column reports a direction", () => {
    render(<DocumentLibrary full />);
    fireEvent.click(screen.getByRole("button", { name: /^document/i }));
    expect(names()).toEqual(["alpha.pdf", "bravo.pdf", "charlie.pdf", "uploading.pdf"]);
    expect(header(/date added/i)).toHaveAttribute("aria-sort", "none");
    fireEvent.click(screen.getByRole("button", { name: /^pages/i }));
    expect(names().slice(0, 2)).toEqual(["alpha.pdf", "bravo.pdf"]); // 9 pages, then 3
    expect(header(/^pages/i)).toHaveAttribute("aria-sort", "descending");
    fireEvent.click(screen.getByRole("button", { name: /^pages/i }));
    expect(names()[0]).toBe("uploading.pdf"); // 0 pages: fewest first
    expect(names().slice(-1)).toEqual(["alpha.pdf"]);
  });
});
