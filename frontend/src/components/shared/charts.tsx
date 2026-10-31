"use client";
import { useState } from "react";

const TRACK = "hsl(var(--muted))";

/** A ring chart. Empty data draws a neutral ring. */
export function Donut({ parts, center, caption, size = 120, className }: { parts: { label: string; value: number; color: string }[]; center: React.ReactNode; caption: string; size?: number; className?: string }) {
  const total = parts.reduce((a, p) => a + p.value, 0);
  const r = 44, c = 2 * Math.PI * r;
  let off = 0;
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" className={className} role="img" aria-label={`${caption}: ${center}`}>
      <circle cx="60" cy="60" r={r} fill="none" stroke={TRACK} strokeWidth="16" />
      {total > 0 && parts.filter((p) => p.value > 0).map((p) => {
        const len = (p.value / total) * c;
        const el = <circle key={p.label} cx="60" cy="60" r={r} fill="none" stroke={p.color} strokeWidth="16" strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-off} transform="rotate(-90 60 60)" />;
        off += len;
        return el;
      })}
      <text x="60" y="61" textAnchor="middle" fontSize="24" fontWeight="800" fill="hsl(var(--foreground))">{center}</text>
      <text x="60" y="76" textAnchor="middle" fontSize="9.5" fill="hsl(var(--muted-foreground))">{caption}</text>
    </svg>
  );
}

/** A ring and its legend side by side: every part with its count, its share and a bar, so the card's whole width carries data. */
export function Breakdown({ parts, center, caption }: { parts: { label: string; value: number; color: string }[]; center: React.ReactNode; caption: string }) {
  const total = parts.reduce((a, p) => a + p.value, 0);
  return (
    <div className="flex flex-col items-center gap-x-8 gap-y-5 sm:flex-row">
      <Donut parts={parts} center={center} caption={caption} size={184} className="h-auto w-44 shrink-0 sm:w-[184px]" />
      <ul className="w-full min-w-0 flex-1 space-y-3.5">
        {parts.map((p) => {
          const pct = total ? (p.value / total) * 100 : 0;
          return (
            <li key={p.label} className="space-y-1.5">
              <div className="flex items-center gap-2 text-sm"><i className="h-3 w-3 shrink-0 rounded-[4px]" style={{ background: p.color }} /><b className="font-semibold">{p.label}</b><span className="ml-auto tabular-nums text-muted-foreground"><b className="text-foreground">{p.value}</b> · {Math.round(pct)}%</span></div>
              <div className="h-2 overflow-hidden rounded-full bg-secondary"><i className="block h-full rounded-full transition-all duration-500" style={{ width: `${pct}%`, background: p.color }} /></div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Cumulative line with a soft fill, for the KPI cards. */
export function Spark({ data, color, w = 110, h = 52 }: { data: number[]; color: string; w?: number; h?: number }) {
  const cum = data.reduce<number[]>((a, v) => [...a, (a[a.length - 1] || 0) + v], []);
  const max = Math.max(...cum, 1);
  const pts = cum.map((v, i) => [(i / Math.max(cum.length - 1, 1)) * w, h - 4 - (v / max) * (h - 12)]);
  const line = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" ");
  const id = "sp" + color.replace(/\W/g, "");
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden>
      <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={color} stopOpacity=".28" /><stop offset="1" stopColor={color} stopOpacity="0" /></linearGradient></defs>
      <path d={`${line} L${w} ${h} L0 ${h}Z`} fill={`url(#${id})`} />
      <path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function MiniBars({ data, color, w = 96, h = 52 }: { data: number[]; color: string; w?: number; h?: number }) {
  const max = Math.max(...data, 1), bw = w / Math.max(data.length, 1);
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden>
      {data.map((v, i) => { const bh = Math.max(3, (v / max) * (h - 4)); return <rect key={i} x={i * bw + 1} y={h - bh} width={bw - 3} height={bh} rx="2" fill={color} opacity={0.25 + 0.75 * (i / data.length)} />; })}
    </svg>
  );
}

/** Documents per page-count bucket, drawn large: gridlines, a bar and count for every bucket, and a tooltip on hover (the tallest bar is shown by default). */
export function PageBars({ buckets }: { buckets: { label: string; count: number }[] }) {
  const max = Math.max(...buckets.map((b) => b.count), 0);
  const step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].find((x) => x * 4 >= max) || Math.ceil(max / 4);
  const top = step * 4, ticks = [0, 1, 2, 3, 4].map((i) => (top / 4) * i);
  const [hover, setHover] = useState<number | null>(null);
  const shown = hover ?? (max ? buckets.findIndex((b) => b.count === max) : null);
  const W = 900, H = 240, L = 48, bw = (W - L) / Math.max(buckets.length, 1);
  return (
    <div className="relative pt-12">
      <svg viewBox={`0 0 ${W} ${H + 34}`} width="100%" role="img" aria-label="Page distribution: number of documents by page count">
        {ticks.map((t) => { const y = H - (t / top) * H; return <g key={t}><line x1={L} x2={W} y1={y} y2={y} stroke="hsl(var(--border))" strokeDasharray={t ? "3 5" : undefined} /><text x={L - 10} y={y + 4} textAnchor="end" fontSize="12" fill="hsl(var(--muted-foreground))">{t}</text></g>; })}
        {buckets.map((b, i) => {
          const bh = (b.count / top) * H, x = L + i * bw + bw * 0.16, w = bw * 0.68, on = i === shown;
          return (
            <g key={b.label} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={L + i * bw} y="0" width={bw} height={H + 28} fill="transparent" />
              <rect x={x} y={H - Math.max(bh, 4)} width={w} height={Math.max(bh, 4)} rx="6" fill={on ? "hsl(var(--primary))" : "hsl(var(--primary) / .35)"} className="transition-colors" />
              {b.count > 0 && <text x={x + w / 2} y={H - bh - 8} textAnchor="middle" fontSize="14" fontWeight="700" fill="hsl(var(--foreground))">{b.count}</text>}
              <text x={x + w / 2} y={H + 22} textAnchor="middle" fontSize="12.5" fontWeight={on ? 700 : 500} fill={on ? "hsl(var(--foreground))" : "hsl(var(--muted-foreground))"}>{b.label}</text>
            </g>
          );
        })}
      </svg>
      {shown !== null && buckets[shown] && (
        <div className="pointer-events-none absolute top-0 -translate-x-1/2 rounded-lg border bg-popover px-3 py-1.5 text-center text-xs shadow-pop" style={{ left: `${((L + shown * bw + bw / 2) / W) * 100}%` }}>
          <b className="block">{buckets[shown].label} pages</b>{buckets[shown].count} document{buckets[shown].count === 1 ? "" : "s"}
        </div>
      )}
      <small className="block pt-1 text-center text-xs text-muted-foreground">Pages per document</small>
    </div>
  );
}
