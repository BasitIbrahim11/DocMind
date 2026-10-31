import type { Box, ClaimEvidence, EvidenceItem, FieldEvidence, RowEvidence, Source } from "./types";

/** A plain page (no highlight): "View document", outline entries, timeline events. */
export const pageItem = (doc_id: string, doc_name: string, page: number): EvidenceItem => ({ doc_id, doc_name, page, boxes: [] });
/** A citation as a place to show in the viewer. */
export const fromSource = (s: Source): EvidenceItem => ({ doc_id: s.doc_id, doc_name: s.doc_name, page: s.page, boxes: s.boxes, side: s.side, quote: s.quote || s.snippet });
export const fromClaim = (e: ClaimEvidence): EvidenceItem => ({ doc_id: e.doc_id, doc_name: e.doc_name, page: e.page, boxes: e.boxes, quote: e.quote, role: e.role });
export const fromField = (doc: { id: string; name: string }, e: FieldEvidence, quote?: string): EvidenceItem => ({ doc_id: doc.id, doc_name: doc.name, page: e.page, boxes: e.boxes, quote });
export const fromRow = (e: RowEvidence, doc_name: string): EvidenceItem => ({ doc_id: e.doc_id, doc_name, page: e.page, boxes: e.boxes, side: e.side, quote: e.quote });

/** A box as CSS percentages of the page, or null when it doesn't fit the page (a bad box is never drawn). */
export function boxStyle(b: Box, page: { width: number; height: number }): React.CSSProperties | null {
  if (b.length !== 4 || !page.width || !page.height || b.some((v) => !Number.isFinite(v))) return null;
  const [x0, y0, x1, y1] = b;
  if (x1 <= x0 || y1 <= y0) return null;
  const pct = (v: number, total: number) => Math.min(100, Math.max(0, (v / total) * 100));
  const left = pct(x0, page.width), top = pct(y0, page.height);
  return { left: left + "%", top: top + "%", width: Math.max(0.2, pct(x1, page.width) - left) + "%", height: Math.max(0.2, pct(y1, page.height) - top) + "%" };
}
