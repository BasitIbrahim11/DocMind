import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { StatusCell } from "@/components/shared/status-cell";
import type { DocRow } from "@/lib/types";

const base = { id: "a", name: "a.pdf", num_pages: 3, size: 10 * 1048576, created: "", error: null, stage: "", progress: 0, enriching: false } as const;

describe("StatusCell", () => {
  it("shows real upload progress: bytes sent, speed and time left", () => {
    const d = { ...base, status: "uploading", pct: 0.5, loaded: 5 * 1048576, speed: 2.5 * 1048576 } as DocRow;
    render(<StatusCell d={d} />);
    expect(screen.getByText(/5\.0 MB of 10\.0 MB · 2\.5 MB\/s · 2s left/)).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Upload progress" })).toBeInTheDocument();
  });

  it("shows the actual pipeline stage and percentage while indexing", () => {
    render(<StatusCell d={{ ...base, status: "processing", stage: "Reading pages 12/23", progress: 0.28 } as DocRow} />);
    expect(screen.getByText("Reading pages 12/23")).toBeInTheDocument();
    expect(screen.getByText("28%")).toBeInTheDocument();
  });

  it("distinguishes ready, AI analysis running, AI analysis pending and errors", () => {
    const { rerender } = render(<StatusCell d={{ ...base, status: "ready" } as DocRow} />);
    expect(screen.getByText("Ready")).toBeInTheDocument();
    rerender(<StatusCell d={{ ...base, status: "ready", enriching: true, stage: "AI analysis: figure 2/7" } as DocRow} />);
    expect(screen.getByText("AI analysis: figure 2/7")).toBeInTheDocument();
    rerender(<StatusCell d={{ ...base, status: "ready", enrich_pending: true } as DocRow} />);
    expect(screen.getByText("AI analysis pending")).toBeInTheDocument();
    rerender(<StatusCell d={{ ...base, status: "error", error: "boom" } as DocRow} />);
    expect(screen.getByText("Error")).toHaveAttribute("title", "boom");
  });
});
