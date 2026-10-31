import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EvidenceItem } from "@/lib/types";

vi.mock("@/lib/api", () => ({
  api: vi.fn(async (path: string) => (/\/pages\/\d+$/.test(path) ? { width: 600, height: 800 } : { num_pages: 5 })),
}));
const open = vi.fn();
vi.mock("@/providers/workspace-provider", () => ({ useWorkspace: () => ({ openEvidence: open }) }));

import { EvidenceButton } from "@/components/evidence/evidence-button";
import { EvidenceViewer } from "@/components/evidence/evidence-viewer";
import { boxStyle, fromClaim, fromSource } from "@/lib/evidence";

const item = (over: Partial<EvidenceItem> = {}): EvidenceItem => ({ doc_id: "aaa", doc_name: "annual_report.pdf", page: 3, boxes: [[60, 80, 300, 120]], quote: "Revenue was $150 million", ...over });
const boxes = () => screen.queryAllByTestId("evidence-box");

describe("evidence viewer", () => {
  beforeEach(() => { open.mockClear(); });

  it("opens on the cited page and draws the highlight where the backend says the text is", async () => {
    render(<EvidenceViewer items={[item()]} index={0} onClose={() => {}} />);
    expect(screen.getByRole("dialog", { name: "Evidence viewer" })).toBeInTheDocument();
    expect(screen.getByText("annual_report.pdf")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText(/Page 3 of 5/)).toBeInTheDocument());
    await waitFor(() => expect(boxes()).toHaveLength(1));
    expect(boxes()[0]).toHaveStyle({ left: "10%", top: "10%", width: "40%", height: "5%" }); // 600 × 800 pt page
    expect(screen.getByAltText("Page 3 of annual_report.pdf")).toHaveAttribute("src", "/api/documents/aaa/pages/3/image");
  });

  it("draws every highlight of a citation with several regions", async () => {
    render(<EvidenceViewer items={[item({ boxes: [[60, 80, 300, 100], [60, 104, 220, 124], [60, 128, 260, 148]] })]} index={0} onClose={() => {}} />);
    await waitFor(() => expect(boxes()).toHaveLength(3));
  });

  it("never draws a box that doesn't fit the page", async () => {
    render(<EvidenceViewer items={[item({ boxes: [[10, 10, 5, 5], [Number.NaN, 0, 1, 1], [0, 0, 10]] })]} index={0} onClose={() => {}} />);
    await waitFor(() => expect(screen.getByText(/Page 3 of 5/)).toBeInTheDocument());
    expect(boxes()).toHaveLength(0);
  });

  it("says so, instead of guessing, when a citation has no exact location", async () => {
    render(<EvidenceViewer items={[item({ boxes: [], quote: "Revenue was $120 million in 2022" })]} index={0} onClose={() => {}} />);
    expect(await screen.findByText(/Exact location unavailable/)).toBeInTheDocument();
    expect(screen.getAllByText("Revenue was $120 million in 2022").length).toBeGreaterThan(0); // the verified passage is shown instead
    expect(boxes()).toHaveLength(0);
  });

  it("switches between several pieces of evidence, across documents, and keeps A and B apart", async () => {
    const items = [item({ side: "A", doc_name: "report-2023.pdf" }), item({ doc_id: "bbb", doc_name: "report-2024.pdf", page: 1, side: "B", boxes: [[10, 10, 110, 50], [10, 60, 110, 90]], quote: "Revenue was $175 million" })];
    render(<EvidenceViewer items={items} index={0} onClose={() => {}} />);
    const list = screen.getByRole("navigation", { name: "Evidence" });
    expect(within(list).getAllByRole("button")).toHaveLength(2);
    expect(within(list).getByText("Revenue was $175 million", { exact: false })).toBeInTheDocument();
    fireEvent.click(within(list).getAllByRole("button")[1]);
    await waitFor(() => expect(screen.getByAltText("Page 1 of report-2024.pdf")).toHaveAttribute("src", "/api/documents/bbb/pages/1/image"));
    await waitFor(() => expect(boxes()).toHaveLength(2));
    expect(screen.getByText(/Evidence 2 of 2/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next evidence" })); // wraps around to the first
    await waitFor(() => expect(screen.getByAltText("Page 3 of report-2023.pdf")).toBeInTheDocument());
  });

  it("navigates pages freely; highlights belong to their own page only", async () => {
    render(<EvidenceViewer items={[item()]} index={0} onClose={() => {}} />);
    await waitFor(() => expect(boxes()).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    await waitFor(() => expect(screen.getByText(/Page 4 of 5/)).toBeInTheDocument());
    expect(boxes()).toHaveLength(0);
    fireEvent.change(screen.getByLabelText("Page number"), { target: { value: "99" } });
    await waitFor(() => expect(screen.getByText(/Page 5 of 5/)).toBeInTheDocument()); // clamped to the document
    fireEvent.change(screen.getByLabelText("Page number"), { target: { value: "3" } });
    await waitFor(() => expect(boxes()).toHaveLength(1));
  });

  it("zooms and can hide the highlights", async () => {
    render(<EvidenceViewer items={[item()]} index={0} onClose={() => {}} />);
    await waitFor(() => expect(boxes()).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(screen.getByRole("button", { name: "Reset zoom" })).toHaveTextContent("125%");
    fireEvent.click(screen.getByRole("button", { name: /Highlights/ }));
    expect(boxes()).toHaveLength(0);
  });

  it("closes with the Close button and with Escape", () => {
    const onClose = vi.fn();
    render(<EvidenceViewer items={[item()]} index={0} onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: "Close viewer" }));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe("evidence button and helpers", () => {
  it("opens the viewer on its own item and offers the rest", () => {
    const items = [item(), item({ page: 7 })];
    render(<EvidenceButton items={items} start={1} />);
    fireEvent.click(screen.getByRole("button", { name: /Evidence: annual_report.pdf, page 7/ }));
    expect(open).toHaveBeenCalledWith(items, 1);
  });

  it("marks Document A and B evidence distinctly and renders nothing without an item", () => {
    const { container, rerender } = render(<EvidenceButton items={[item({ side: "B" })]} side="B" />);
    expect(screen.getByRole("button")).toHaveTextContent("B");
    rerender(<EvidenceButton items={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("converts backend citations without inventing locations", () => {
    expect(fromSource({ doc_id: "d", doc_name: "n.pdf", page: 2, kind: "text", snippet: "s", score: 1, boxes: [], locate: null, side: "A" })).toMatchObject({ page: 2, boxes: [], side: "A" });
    expect(fromClaim({ doc_id: "d", doc_name: "n.pdf", page: 4, quote: "q", role: "contradicting", boxes: [[1, 2, 3, 4]] })).toMatchObject({ role: "contradicting", boxes: [[1, 2, 3, 4]] });
  });

  it("turns page points into percentages and rejects bad boxes", () => {
    expect(boxStyle([30, 40, 90, 80], { width: 300, height: 400 })).toEqual({ left: "10%", top: "10%", width: "20%", height: "10%" });
    expect(boxStyle([30, 40, 30, 80], { width: 300, height: 400 })).toBeNull();
    expect(boxStyle([30, 40, 90, 80], { width: 0, height: 400 })).toBeNull();
  });
});
