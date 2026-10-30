"use client";
import { useState } from "react";

const TRACK = "hsl(var(--muted))";

/** A ring chart. Empty data draws a neutral ring. */
export function Donut({ parts, center, caption, size = 120 }: { parts: { label: string; value: number; color: string }[]; center: React.ReactNode; caption: string; size?: number }) {
  const total = parts.reduce((a, p) => a + p.value, 0);
  const r = 44, c = 2 * Math.PI * r;
  let off = 0;
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" role="img" aria-label={`${caption}: ${center}`}>
      <circle cx="60" cy="60" r={r} fill="none" stroke={TRACK} strokeWidth="16" />
      {total > 0 && parts.filter((p) => p.value > 0).map((p) => {
        const len = (p.value / total) * c;
        const el = <circle key={p.label} cx="60" cy="60" r={r} fill="none" stroke={p.color} strokeWidth="16" strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-off} transform="rotate(-90 60 60)" />;
        off += len;
        return el;
      })}
      <text x="60" y="58" textAnchor="middle" fontSize="22" fontWeight="800" fill="hsl(var(--foreground))">{center}</text>
      <text x="60" y="73" textAnchor="middle" fontSize="9.5" fill="hsl(var(--muted-foreground))">{caption}</text>
    </svg>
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

/** Documents per page-count bucket, with a tooltip on hover (the tallest bar is shown by default). */
export function PageBars({ buckets }: { buckets: { label: string; count: number }[] }) {
  const max = Math.max(...buckets.map((b) => b.count), 0);
  const step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].find((x) => x * 4 >= max) || Math.ceil(max / 4);
  const top = step * 4, ticks = [0, 1, 2, 3, 4].map((i) => (top / 4) * i);
  const [hover, setHover] = useState<number | null>(null);
  const shown = hover ?? (max ? buckets.findIndex((b) => b.count === max) : null);
  const W = 330, H = 130, L = 34, bw = (W - L) / Math.max(buckets.length, 1);
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H + 24}`} width="100%" role="img" aria-label="Page distribution">
        {ticks.map((t) => { const y = H - (t / top) * H; return <g key={t}><line x1={L} x2={W} y1={y} y2={y} stroke="hsl(var(--border))" /><text x={L - 6} y={y + 3} textAnchor="end" fontSize="9" fill="hsl(var(--muted-foreground))">{t}</text></g>; })}
        {buckets.map((b, i) => {
          const bh = (b.count / top) * H, x = L + i * bw + bw * 0.18;
          return (
            <g key={b.label} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={L + i * bw} y="0" width={bw} height={H + 18} fill="transparent" />
              <rect x={x} y={H - Math.max(bh, 3)} width={bw * 0.64} height={Math.max(bh, 3)} rx="3" fill={i === shown ? "hsl(var(--primary))" : "hsl(var(--primary) / .3)"} />
              {b.count > 0 && <text x={x + bw * 0.32} y={H - bh - 5} textAnchor="middle" fontSize="9.5" fill="hsl(var(--foreground))">{b.count}</text>}
              <text x={x + bw * 0.32} y={H + 14} textAnchor="middle" fontSize="9.5" fill="hsl(var(--muted-foreground))">{b.label}</text>
            </g>
          );
        })}
      </svg>
      {shown !== null && buckets[shown] && (
        <div className="pointer-events-none absolute top-0 -translate-x-1/2 rounded-lg border bg-popover px-2.5 py-1 text-center text-[11px] shadow-pop" style={{ left: `${((L + shown * bw + bw / 2) / W) * 100}%` }}>
          <b className="block">{buckets[shown].label} pages</b>{buckets[shown].count} document{buckets[shown].count === 1 ? "" : "s"}
        </div>
      )}
      <small className="block text-center text-[11px] text-muted-foreground">Number of pages</small>
    </div>
  );
}
