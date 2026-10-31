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
