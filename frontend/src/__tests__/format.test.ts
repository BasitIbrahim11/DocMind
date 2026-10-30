import { describe, expect, it, vi } from "vitest";
import { ago, fmtSize, initials, kindOf, labelOf, toCsv } from "@/lib/format";

describe("format helpers", () => {
  it("formats sizes", () => {
    expect(fmtSize(0)).toBe("");
    expect(fmtSize(2048)).toBe("2 KB");
    expect(fmtSize(5 * 1048576)).toBe("5.0 MB");
    expect(fmtSize(3 * 1073741824)).toBe("3.0 GB");
  });
  it("describes relative time", () => {
    vi.useFakeTimers().setSystemTime(new Date("2026-01-01T12:00:00Z"));
    expect(ago("2026-01-01T11:59:50Z")).toBe("just now");
    expect(ago("2026-01-01T11:30:00Z")).toBe("30 min ago");
    expect(ago("2026-01-01T09:00:00Z")).toBe("3 hours ago");
    expect(ago(new Date("2025-12-31T12:00:00Z").getTime() / 1000)).toBe("1 day ago");
    vi.useRealTimers();
  });
  it("classifies files", () => {
    expect(kindOf("a.PDF")).toBe("PDF");
    expect(kindOf("scan.tiff")).toBe("TIFF");
    expect(kindOf("x.jpeg")).toBe("Image");
    expect(kindOf("notes.epub")).toBe("Other");
  });
  it("builds initials and labels", () => {
    expect(initials({ name: "Basit Ibrahim", email: "b@x.io" })).toBe("BI");
    expect(initials({ name: "", email: "solo@x.io" })).toBe("SX");
    expect(labelOf("invoice_total_amount")).toBe("Invoice Total Amount");
  });
  it("quotes CSV cells correctly", () => {
    expect(toCsv([{ a: "x,y", b: 'say "hi"', c: null }, { a: 1, d: [1, 2] }])).toBe('a,b,c,d\n"x,y","say ""hi""",,\n1,,,"[1,2]"');
  });
});
