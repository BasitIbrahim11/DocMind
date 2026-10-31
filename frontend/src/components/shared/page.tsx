import type { LucideIcon } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { HeroCard, type Hue } from "./hero";
import { IconTile, SectionHead, type Tint } from "./section";

/** Every page starts with this card. With an `art` it is the section's illustrated hero; without, a compact icon + title bar. */
export function PageHeader({ icon, tint = "primary", title, description, actions, className, art, hue, eyebrow }: {
  icon: LucideIcon; tint?: Tint; title: string; description?: React.ReactNode; actions?: React.ReactNode; className?: string; art?: React.ReactNode; hue?: Hue; eyebrow?: string;
}) {
  if (art) return <HeroCard icon={icon} eyebrow={eyebrow ?? title} title={title} description={description} actions={actions} art={art} hue={hue} className={className} />;
  return (
    <header className={cn("surface flex flex-wrap items-center gap-x-4 gap-y-3 card-pad", className)}>
      <IconTile icon={icon} tint={tint} className="h-12 w-12 rounded-2xl [&_svg]:h-6 [&_svg]:w-6" />
      <div className="min-w-0 flex-1 basis-60">
        <h1 className="text-[22px] font-extrabold leading-tight tracking-tight">{title}</h1>
        {description && <p className="mt-0.5 text-[13.5px] text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

/** Standard page frame: header card + a vertical stack of section cards. */
export function Page({ children, width = "max-w-7xl", ...header }: React.ComponentProps<typeof PageHeader> & { children: React.ReactNode; width?: string }) {
  return (
    <div className={cn("mx-auto w-full space-y-5", width)}>
      <PageHeader {...header} />
      {children}
    </div>
  );
}

/** A titled card: tinted icon, title, description and optional actions, then the content. */
export function SectionCard({ id, icon, tint, title, description, action, children, className, bodyClassName }: {
  id?: string; icon?: LucideIcon; tint?: Tint; title?: React.ReactNode; description?: React.ReactNode; action?: React.ReactNode;
  children?: React.ReactNode; className?: string; bodyClassName?: string;
}) {
  return (
    <Card id={id} className={cn("scroll-mt-24", className)}>
      <CardContent className={cn("space-y-4", bodyClassName)}>
        {title && <SectionHead icon={icon} tint={tint} title={title} description={description} action={action} />}
        {children}
      </CardContent>
    </Card>
  );
}
