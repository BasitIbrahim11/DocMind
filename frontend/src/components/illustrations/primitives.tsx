import type { ReactNode } from "react";

/**
 * Building blocks for the section illustrations: soft, rounded, semi-3D shapes drawn as plain SVG (no images, no libraries).
 * Depth comes from three cheap ingredients: a vertical gradient on every face, a white gloss on its top edge and a blurred
 * ambient shadow under every floating object. Gradients are defined once per scene by <ArtDefs/> (ids are shared and identical).
 */
function ArtDefs() {
  const lin = (id: string, a: string, b: string) => (
    <linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={a} /><stop offset="1" stopColor={b} /></linearGradient>
  );
  return (
    <defs>
      {lin("ia-paper", "#ffffff", "#eef1fd")}
      {lin("ia-blue", "#9cc3ff", "#5b8def")}
      {lin("ia-violet", "#cdbfff", "#8b6cf0")}
      {lin("ia-lav", "#ebe5ff", "#c3b3ff")}
      {lin("ia-cyan", "#b4f3fd", "#3fbdf0")}
      {lin("ia-teal", "#a7f5e6", "#2fcfbd")}
      {lin("ia-mint", "#d5fbe9", "#7fe3b6")}
      {lin("ia-sky", "#e3f1ff", "#b9d9ff")}
      {lin("ia-gloss", "#ffffff", "#ffffff")}
      <linearGradient id="ia-fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity=".85" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></linearGradient>
      <radialGradient id="ia-orb" cx=".35" cy=".28" r=".85"><stop offset="0" stopColor="#ffffff" /><stop offset=".28" stopColor="#c8b8ff" /><stop offset=".7" stopColor="#7c5cf0" /><stop offset="1" stopColor="#5646d8" /></radialGradient>
      <radialGradient id="ia-orb-teal" cx=".35" cy=".28" r=".85"><stop offset="0" stopColor="#ffffff" /><stop offset=".3" stopColor="#a8f2e4" /><stop offset=".75" stopColor="#25c2b0" /><stop offset="1" stopColor="#139a97" /></radialGradient>
      <radialGradient id="ia-orb-blue" cx=".35" cy=".28" r=".85"><stop offset="0" stopColor="#ffffff" /><stop offset=".3" stopColor="#b6d4ff" /><stop offset=".75" stopColor="#4f8dfd" /><stop offset="1" stopColor="#3b6fe0" /></radialGradient>
      <filter id="ia-blur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="7" /></filter>
      <filter id="ia-lift" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy="7" stdDeviation="7" floodColor="#4b57b8" floodOpacity=".2" /></filter>
    </defs>
  );
}

/** Wrapper every scene uses: fixed viewBox, decorative (hidden from assistive technology). */
export function Scene({ children, className }: { children: ReactNode; className?: string }) {
  return <svg viewBox="0 0 360 250" className={className} aria-hidden focusable="false" role="presentation"><ArtDefs />{children}</svg>;
}

export const Shadow = ({ cx, cy, rx, ry = rx * 0.22, o = 0.28 }: { cx: number; cy: number; rx: number; ry?: number; o?: number }) => (
  <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill="#4b57b8" opacity={o} filter="url(#ia-blur)" />
);

/** A floating rounded card with a lit top edge. `rot` tilts it around its centre. */
export function Sheet({ x, y, w, h, r = 14, rot = 0, fill = "url(#ia-paper)", stroke = "#d7ddf7", children }: {
  x: number; y: number; w: number; h: number; r?: number; rot?: number; fill?: string; stroke?: string; children?: ReactNode;
}) {
  return (
    <g transform={`rotate(${rot} ${x + w / 2} ${y + h / 2})`}>
      <rect x={x} y={y} width={w} height={h} rx={r} fill={fill} stroke={stroke} strokeWidth="1" filter="url(#ia-lift)" />
      <rect x={x + 1} y={y + 1} width={w - 2} height={Math.min(h * 0.42, 40)} rx={r - 1} fill="url(#ia-fade)" opacity=".55" />
      {children}
    </g>
  );
}

/** Text-like bars. */
export function Lines({ x, y, w, rows = 4, gap = 11, h = 5, color = "#cfd6f6", widths }: { x: number; y: number; w: number; rows?: number; gap?: number; h?: number; color?: string; widths?: number[] }) {
  const ws = widths ?? [1, 0.86, 0.94, 0.62, 0.78, 0.5];
  return <g>{Array.from({ length: rows }, (_, i) => <rect key={i} x={x} y={y + i * gap} width={w * ws[i % ws.length]} height={h} rx={h / 2} fill={color} />)}</g>;
}

/** A glossy sphere. */
export function Orb({ cx, cy, r, fill = "url(#ia-orb)" }: { cx: number; cy: number; r: number; fill?: string }) {
  return (
    <g>
      <circle cx={cx} cy={cy} r={r} fill={fill} filter="url(#ia-lift)" />
      <ellipse cx={cx - r * 0.3} cy={cy - r * 0.42} rx={r * 0.42} ry={r * 0.24} fill="#fff" opacity=".6" transform={`rotate(-28 ${cx - r * 0.3} ${cy - r * 0.42})`} />
    </g>
  );
}

/** A four-point sparkle. */
export const Spark = ({ x, y, s = 10, fill = "#fff", o = 1 }: { x: number; y: number; s?: number; fill?: string; o?: number }) => (
  <path d={`M${x} ${y - s} C${x + s * 0.18} ${y - s * 0.2} ${x + s * 0.2} ${y - s * 0.18} ${x + s} ${y} C${x + s * 0.2} ${y + s * 0.18} ${x + s * 0.18} ${y + s * 0.2} ${x} ${y + s} C${x - s * 0.18} ${y + s * 0.2} ${x - s * 0.2} ${y + s * 0.18} ${x - s} ${y} C${x - s * 0.2} ${y - s * 0.18} ${x - s * 0.18} ${y - s * 0.2} ${x} ${y - s}Z`} fill={fill} opacity={o} />
);

/** A rounded tile with a gradient face (file-format chips, KPI blocks, badges). */
export function Tile({ x, y, w, h, fill, r = 10, rot = 0, children }: { x: number; y: number; w: number; h: number; fill: string; r?: number; rot?: number; children?: ReactNode }) {
  return (
    <g transform={`rotate(${rot} ${x + w / 2} ${y + h / 2})`}>
      <rect x={x} y={y} width={w} height={h} rx={r} fill={fill} filter="url(#ia-lift)" />
      <rect x={x + 2} y={y + 2} width={w - 4} height={h * 0.4} rx={r - 2} fill="#fff" opacity=".28" />
      {children}
    </g>
  );
}

export const Dot = ({ cx, cy, r = 3, fill = "#fff", o = 0.9 }: { cx: number; cy: number; r?: number; fill?: string; o?: number }) => <circle cx={cx} cy={cy} r={r} fill={fill} opacity={o} />;
