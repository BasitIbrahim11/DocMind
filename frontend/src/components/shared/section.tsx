import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

const TINT = {
  primary: "bg-primary-soft text-primary", blue: "bg-info-soft text-info", green: "bg-success-soft text-success",
  orange: "bg-orange-500/12 text-orange-500", purple: "bg-violet-500/12 text-violet-500", red: "bg-destructive-soft text-destructive",
};
export type Tint = keyof typeof TINT;

export function IconTile({ icon: Icon, tint = "primary", className }: { icon: LucideIcon; tint?: Tint; className?: string }) {
  return <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-xl", TINT[tint], className)}><Icon className="h-5 w-5" /></span>;
}

/** Card heading: tinted icon tile + title/description + optional right-hand action. */
export function SectionHead({ icon, tint, title, description, action, className }: { icon?: LucideIcon; tint?: Tint; title: React.ReactNode; description?: React.ReactNode; action?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex items-start gap-3", className)}>
      {icon && <IconTile icon={icon} tint={tint} />}
      <div className="min-w-0 flex-1"><h2 className="text-[15px] font-bold leading-tight tracking-tight">{title}</h2>{description && <p className="mt-0.5 text-[13px] text-muted-foreground">{description}</p>}</div>
      {action}
    </div>
  );
}

export function StatCard({ icon, tint, label, value, hint, className }: { icon: LucideIcon; tint?: Tint; label: string; value: React.ReactNode; hint?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("surface flex items-center gap-4 card-pad", className)}>
      <IconTile icon={icon} tint={tint} className="h-12 w-12 rounded-2xl [&_svg]:h-6 [&_svg]:w-6" />
      <div className="min-w-0"><span className="block text-[13px] text-muted-foreground">{label}</span><b className="block truncate text-2xl font-extrabold leading-tight tracking-tight">{value}</b>{hint && <small className="block text-xs text-muted-foreground">{hint}</small>}</div>
    </div>
  );
}

/** Hero banner used at the top of tool pages. */
export function Hero({ tag, title, children, art, className }: { tag?: React.ReactNode; title: React.ReactNode; children?: React.ReactNode; art?: React.ReactNode; className?: string }) {
  return (
    <section className={cn("relative overflow-hidden rounded-2xl border bg-gradient-to-br from-primary-soft via-card to-card card-pad", className)}>
      <div className="relative z-10 max-w-2xl space-y-3">
        {tag && <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-bold text-primary">{tag}</span>}
        <h2 className="text-[28px] font-extrabold leading-[1.15] tracking-tight md:text-[34px]">{title}</h2>
        {children && <div className="text-[15px] text-muted-foreground">{children}</div>}
      </div>
      {art && <div className="pointer-events-none absolute inset-y-0 right-0 hidden w-[42%] items-center justify-center opacity-90 lg:flex" aria-hidden>{art}</div>}
    </section>
  );
}
