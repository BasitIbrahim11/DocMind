import { cn } from "@/lib/utils";

export function Logo({ className }: { className?: string }) {
  return (
    <div className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-primary to-violet-400 text-lg font-extrabold text-white shadow-glow", className)}>D</div>
  );
}
export const Brand = ({ dark }: { dark?: boolean }) => (
  <div className="flex items-center gap-3">
    <Logo />
    <div className="leading-tight">
      <b className={cn("block text-[17px] font-extrabold tracking-tight", dark ? "text-white" : "text-foreground")}>DocMind</b>
      <span className={cn("text-xs", dark ? "text-sidebar-muted" : "text-muted-foreground")}>Document Intelligence</span>
    </div>
  </div>
);
