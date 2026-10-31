"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Brand } from "@/components/shared/brand";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/providers/workspace-provider";
import { GROUPS, NAV } from "./nav";

export function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const path = usePathname();
  const { prefs } = useWorkspace();
  const items = NAV.filter((n) => n.href !== "/visuals" || prefs.visual_ai);
  return (
    <nav className="flex h-full flex-col gap-1 overflow-y-auto bg-sidebar px-3.5 py-5 text-sidebar-foreground" aria-label="Main">
      <div className="px-2 pb-4"><Brand dark /></div>
      {(Object.keys(GROUPS) as (keyof typeof GROUPS)[]).map((g) => (
        <div key={g} className="flex flex-col gap-0.5">
          <p className="px-3 pb-1 pt-4 text-[11px] font-bold uppercase tracking-widest text-sidebar-muted">{GROUPS[g]}</p>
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
    </nav>
  );
}
