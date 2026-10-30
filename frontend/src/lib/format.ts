export const fmtSize = (b?: number | null) =>
  !b ? "" : b >= 1073741824 ? (b / 1073741824).toFixed(1) + " GB" : b >= 1048576 ? (b / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(b / 1024)) + " KB";

export const fmtBytes = (b: number) => fmtSize(b) || "0 KB";

/** "3 min ago" from an ISO string or unix seconds. */
export const ago = (t: string | number): string => {
  const ms = typeof t === "number" ? t * 1000 : new Date(t).getTime();
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return "just now";
  const [n, u] = s < 3600 ? [Math.floor(s / 60), "min"] : s < 86400 ? [Math.floor(s / 3600), "hour"] : [Math.floor(s / 86400), "day"];
  return `${n} ${u}${u !== "min" && n !== 1 ? "s" : ""} ago`;
};

export const initials = (u: { name?: string; email: string }) =>
  (u.name || u.email).split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join("") || "U";

export type FileKind = "PDF" | "Image" | "TIFF" | "Other";
export const kindOf = (name: string): FileKind => {
  const e = (name.split(".").pop() || "").toLowerCase();
  return e === "pdf" ? "PDF" : e === "tif" || e === "tiff" ? "TIFF" : ["png", "jpg", "jpeg", "bmp", "webp"].includes(e) ? "Image" : "Other";
};

export const labelOf = (key: string) => key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

/** Downloads text or a blob as a file. */
export function download(name: string, data: BlobPart, type = "text/plain") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Flat rows → CSV (RFC 4180 quoting). */
export function toCsv(rows: Record<string, unknown>[]): string {
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const q = (v: unknown) => {
    const s = v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.join(","), ...rows.map((r) => cols.map((c) => q(r[c])).join(","))].join("\n");
}
