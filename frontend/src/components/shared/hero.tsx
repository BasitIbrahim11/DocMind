import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/** Each section's own colour identity (two HSL triples feeding the glows and the eyebrow). All stay in the soft blue–violet–teal family. */
const HUES = {
  violet: ["258 85% 68%", "232 85% 70%"], cyan: ["196 88% 56%", "224 85% 68%"], teal: ["172 70% 46%", "196 85% 58%"],
  blue: ["218 90% 64%", "262 80% 72%"], mint: ["160 62% 46%", "205 85% 62%"], lavender: ["270 75% 74%", "214 88% 70%"], sky: ["205 90% 62%", "172 70% 52%"],
} as const;
export type Hue = keyof typeof HUES;

/**
 * The introductory card at the top of a section: eyebrow, title, description, actions and a purpose-built illustration over
 * soft radial glows. The illustration is decorative and hides below the `md` breakpoint so phones get the text first.
 */
export function HeroCard({ icon: Icon, eyebrow, title, description, actions, art, hue = "violet", className, children }: {
  icon?: LucideIcon; eyebrow?: string; title: React.ReactNode; description?: React.ReactNode; actions?: React.ReactNode; art?: React.ReactNode; hue?: Hue; className?: string; children?: React.ReactNode;
}) {
  const [a, b] = HUES[hue];
  return (
    <header style={{ "--h1": a, "--h2": b } as React.CSSProperties}
      className={cn("group relative isolate overflow-hidden rounded-3xl border bg-card shadow-card", className)}>
      <div aria-hidden className="pointer-events-none absolute -right-16 -top-24 -z-10 h-[420px] w-[420px] rounded-full opacity-90 blur-2xl dark:opacity-40" style={{ background: "radial-gradient(closest-side, hsl(var(--h1) / .26), transparent)" }} />
      <div aria-hidden className="pointer-events-none absolute -bottom-32 left-1/4 -z-10 h-[320px] w-[320px] rounded-full opacity-80 blur-2xl dark:opacity-30" style={{ background: "radial-gradient(closest-side, hsl(var(--h2) / .16), transparent)" }} />
      <div className={cn("grid items-center gap-x-6 gap-y-4 p-6 md:p-8", art && "md:grid-cols-[minmax(0,1fr)_minmax(220px,340px)]")}>
        <div className="min-w-0 space-y-3">
          {eyebrow && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[hsl(var(--h1)/.13)] px-3 py-1 text-xs font-bold text-[hsl(var(--h1))] dark:brightness-125">
              {Icon && <Icon className="h-3.5 w-3.5" />}{eyebrow}
            </span>
          )}
          <h1 className="text-[26px] font-extrabold leading-[1.12] tracking-tight md:text-[32px]">{title}</h1>
          {description && <p className="max-w-xl text-[14.5px] leading-relaxed text-muted-foreground">{description}</p>}
          {children}
          {actions && <div className="flex flex-wrap items-center gap-2.5 pt-1">{actions}</div>}
        </div>
        {art && <div aria-hidden className="hidden transition-transform duration-500 ease-out group-hover:-translate-y-1 md:block">{art}</div>}
      </div>
    </header>
  );
}
