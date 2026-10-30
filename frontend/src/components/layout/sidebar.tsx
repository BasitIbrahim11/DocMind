"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Cpu } from "lucide-react";
import { Brand } from "@/components/shared/brand";
import { Progress } from "@/components/ui/progress";
import { fmtBytes } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/providers/workspace-provider";
import { GROUPS, NAV } from "./nav";

export function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const path = usePathname();
  const { status, dash, offline, prefs } = useWorkspace();
  const storage = dash?.storage;
  const pct = storage?.quota ? Math.min(100, Math.round((storage.used / storage.quota) * 100)) : 0;
  const llm = status?.llm;
  const modelLine = !llm?.available ? "No model connected"
    : llm.state === "loading" ? "Loading model…"
    : `${llm.model}${llm.quantization && llm.quantization !== "none" ? ` · ${llm.quantization}` : ""}`;
  const items = NAV.filter((n) => n.href !== "/visuals" || prefs.visual_ai);
  return (
    <nav className="flex h-full flex-col gap-1 bg-sidebar px-3.5 py-5 text-sidebar-foreground" aria-label="Main">
      <div className="px-2 pb-5"><Brand dark /></div>
      {(Object.keys(GROUPS) as (keyof typeof GROUPS)[]).map((g) => (
        <div key={g} className="flex flex-col gap-0.5">
          {GROUPS[g] && <p className="px-3 pb-1 pt-4 text-[11px] font-bold uppercase tracking-widest text-sidebar-muted">{GROUPS[g]}</p>}
          {items.filter((n) => n.group === g).map(({ href, label, icon: Icon }) => {
            const on = path === href || path.startsWith(href + "/");
            return (
              <Link key={href} href={href} onClick={onNavigate} aria-current={on ? "page" : undefined}
                className={cn("group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-all",
                  on ? "bg-primary text-primary-foreground shadow-glow" : "hover:bg-white/10 hover:text-white")}>
                <Icon className="h-[18px] w-[18px]" />{label}
              </Link>
            );
          })}
        </div>
      ))}
      <div className="mt-auto space-y-2.5 rounded-xl border border-sidebar-border bg-white/5 p-3.5 text-[12.5px]">
        <div className="flex items-center gap-2 font-semibold text-white">
          <span className={cn("h-2 w-2 rounded-full", offline ? "bg-red-400" : "bg-emerald-400 shadow-[0_0_8px] shadow-emerald-400/70")} />
          {offline ? "Backend offline" : "Backend online"}
        </div>
        <div className="flex items-center gap-2 text-sidebar-muted"><Cpu className="h-3.5 w-3.5 shrink-0" /><span className="truncate" title={modelLine}>{modelLine}</span></div>
        {status?.vram && <div className="text-sidebar-muted">GPU memory: {(status.vram.used_mb / 1024).toFixed(1)} / {(status.vram.total_mb / 1024).toFixed(0)} GB</div>}
        {storage && (
          <div className="space-y-1.5">
            <div className="flex justify-between text-sidebar-muted"><span>Storage</span><span>{fmtBytes(storage.used)}{storage.quota ? ` / ${fmtBytes(storage.quota)}` : ""}</span></div>
            {storage.quota > 0 && <Progress value={Math.max(pct, 1.5)} className="h-1.5 bg-white/10" aria-label="Storage used" />}
          </div>
        )}
      </div>
    </nav>
  );
}
