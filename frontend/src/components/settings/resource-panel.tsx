"use client";
import { useEffect, useState } from "react";
import { Activity, Cpu, MemoryStick, Thermometer, Zap, type LucideIcon } from "lucide-react";
import { STATE_META, backendLabel } from "@/components/shared/model-status";
import { SectionCard } from "@/components/shared/page";
import { Badge } from "@/components/ui/badge";
import { api } from "@/lib/api";
import type { Resources } from "@/lib/types";
import { cn } from "@/lib/utils";

const EVERY_MS = 2000, KEEP = 45;
const gb = (mb: number) => (mb / 1024).toFixed(1);
/** Meters turn amber and red as a resource runs out; below that they keep the brand colour. */
const level = (pct: number) => (pct >= 90 ? "bg-destructive" : pct >= 75 ? "bg-warning" : "bg-primary");

/** The last readings as a line, scaled to `max` (0–100 for percentages). Drawn only once there are at least two points. */
function Trend({ values, max = 100, label }: { values: (number | null)[]; max?: number; label: string }) {
  const pts = values.map((v, i) => (v === null ? null : [(i / (KEEP - 1)) * 100, 28 - (Math.min(v, max) / max) * 26] as const));
  const d = pts.reduce<string>((s, p, i) => (p ? `${s}${i && pts[i - 1] ? "L" : "M"}${p[0].toFixed(1)} ${p[1].toFixed(1)}` : s), "");
  return (
    <svg viewBox="0 0 100 30" preserveAspectRatio="none" className="h-8 w-full" role="img" aria-label={`${label}, last ${values.length} readings`}>
      <line x1="0" x2="100" y1="28" y2="28" stroke="hsl(var(--border))" strokeWidth="1" vectorEffect="non-scaling-stroke" />
      {values.length > 1 && d && <path d={d} fill="none" stroke="hsl(var(--primary))" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />}
    </svg>
  );
}

function Meter({ icon: Icon, label, value, unit, pct, detail, trend, unavailable }: {
  icon: LucideIcon; label: string; value: string | null; unit?: string; pct: number | null; detail?: React.ReactNode; trend?: (number | null)[]; unavailable?: string;
}) {
  const off = value === null;
  return (
    <div className="flex min-w-0 flex-col gap-2.5 rounded-xl border bg-card p-4">
      <div className="flex items-center gap-2 text-[13px] font-semibold text-muted-foreground"><Icon className="h-4 w-4 text-primary" />{label}</div>
      {off ? (
        <div><b className="block text-2xl font-extrabold text-muted-foreground">Unavailable</b><small className="text-xs text-muted-foreground">{unavailable}</small></div>
      ) : (
        <>
          <div className="flex items-baseline gap-1"><b className="text-[28px] font-extrabold leading-none tracking-tight tabular-nums">{value}</b>{unit && <span className="text-sm font-semibold text-muted-foreground">{unit}</span>}</div>
          {pct !== null && <div className="h-2 overflow-hidden rounded-full bg-secondary" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}><i className={cn("block h-full rounded-full transition-all duration-500", level(pct))} style={{ width: `${Math.max(pct, 1.5)}%` }} /></div>}
          {trend && <Trend values={trend} label={label} />}
          {detail && <small className="truncate text-xs text-muted-foreground">{detail}</small>}
        </>
      )}
    </div>
  );
}

/** Settings → AI Models (administrators): real GPU, CPU and RAM readings from the server, refreshed every two seconds while this tab is on screen. */
export function ResourcePanel() {
  const [now, setNow] = useState<Resources | null>(null);
  const [past, setPast] = useState<Resources[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true, busy = false;
    const read = () => {
      if (busy || document.hidden) return;
      busy = true;
      api<Resources>("/resources").then((r) => { if (live) { setNow(r); setFailed(false); setPast((p) => [...p, r].slice(-KEEP)); } })
        .catch(() => { if (live) setFailed(true); }).finally(() => { busy = false; });
    };
    read();
    const t = setInterval(read, EVERY_MS);
    return () => { live = false; clearInterval(t); };
  }, []);

  const g = now?.gpu, gpu = g && g.available ? g : null;
  const m = now?.model, meta = m ? STATE_META[m.state] : null;
  const vramPct = gpu ? (gpu.used_mb / gpu.total_mb) * 100 : null;
  const ramPct = now?.ram ? (now.ram.used_mb / now.ram.total_mb) * 100 : null;
  const series = <T,>(pick: (r: Resources) => T | null | undefined) => past.map((r) => pick(r) ?? null) as (number | null)[];
  const noGpu = g && !g.available ? g.reason : "The driver did not report this value.";
  return (
    <SectionCard icon={Activity} tint="green" title="System resources" description="Measured on the server right now and refreshed every 2 seconds while this tab is open."
      action={<Badge variant={failed ? "destructive" : "success"}><i className={cn("h-1.5 w-1.5 rounded-full", failed ? "bg-destructive" : "animate-pulse bg-success")} />{failed ? "Not updating" : "Live"}</Badge>}>
      {!now ? <p className="text-sm text-muted-foreground">{failed ? "Cannot read the server's resources." : "Reading the server…"}</p> : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <Meter icon={Zap} label="GPU utilization" value={gpu?.utilization != null ? String(gpu.utilization) : null} unit="%" pct={gpu?.utilization ?? null} unavailable={noGpu}
            trend={series((r) => (r.gpu.available ? r.gpu.utilization : null))} detail={gpu ? `${gpu.name}${gpu.driver ? ` · driver ${gpu.driver}` : ""}` : undefined} />
          <Meter icon={MemoryStick} label="GPU memory (VRAM)" value={gpu ? gb(gpu.used_mb) : null} unit={gpu ? `/ ${gb(gpu.total_mb)} GB` : undefined} pct={vramPct} unavailable={noGpu}
            trend={series((r) => (r.gpu.available ? (r.gpu.used_mb / r.gpu.total_mb) * 100 : null))} detail={gpu ? `${gb(gpu.total_mb - gpu.used_mb)} GB free${m?.vram_mb ? ` · model holds ${gb(m.vram_mb)} GB` : ""}` : undefined} />
          <Meter icon={Thermometer} label="GPU temperature" value={gpu?.temperature_c != null ? String(gpu.temperature_c) : null} unit="°C" pct={gpu?.temperature_c != null ? Math.min(100, (gpu.temperature_c / 100) * 100) : null} unavailable={noGpu}
            trend={series((r) => (r.gpu.available ? r.gpu.temperature_c : null))} detail={gpu?.temperature_c != null ? "Core temperature" : undefined} />
          <Meter icon={Cpu} label="CPU utilization" value={now.cpu.percent !== null ? now.cpu.percent.toFixed(0) : null} unit="%" pct={now.cpu.percent} unavailable="The server could not read CPU load."
            trend={series((r) => r.cpu.percent)} detail={now.cpu.cores ? `${now.cpu.cores} logical cores` : undefined} />
          <Meter icon={MemoryStick} label="RAM" value={now.ram ? gb(now.ram.used_mb) : null} unit={now.ram ? `/ ${gb(now.ram.total_mb)} GB` : undefined} pct={ramPct} unavailable="The server could not read memory use."
            trend={series((r) => (r.ram ? (r.ram.used_mb / r.ram.total_mb) * 100 : null))} detail={now.ram ? `${gb(now.ram.total_mb - now.ram.used_mb)} GB available` : undefined} />
          <div className="flex min-w-0 flex-col gap-2.5 rounded-xl border bg-card p-4">
            <div className="flex items-center gap-2 text-[13px] font-semibold text-muted-foreground"><Cpu className="h-4 w-4 text-primary" />Active AI model</div>
            {m && meta && (
              <>
                <b className="truncate text-xl font-extrabold leading-tight" title={m.model ?? undefined}>{m.model ?? "No model selected"}</b>
                <div className="flex flex-wrap items-center gap-2"><Badge variant="primary">{backendLabel(m.backend)}</Badge><Badge variant={meta.tone}>{meta.label}</Badge><Badge variant={m.available ? "success" : "warning"}>{m.available ? "Available" : "Not available"}</Badge></div>
                <small className="text-xs text-muted-foreground">{m.detail}</small>
              </>
            )}
          </div>
        </div>
      )}
    </SectionCard>
  );
}
