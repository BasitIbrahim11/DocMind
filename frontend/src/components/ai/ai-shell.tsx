"use client";
import type { LucideIcon } from "lucide-react";
import { FileText } from "lucide-react";
import { MultiDocSelect } from "@/components/shared/doc-select";
import type { DocMeta } from "@/lib/types";
import { cn } from "@/lib/utils";

/** "Select document(s)" card shared by Ask & Reason and Visual Intelligence. */
export function SelectCard({ docs, value, onChange, hint, subtitle, count, className }: { docs: DocMeta[]; value: string[]; onChange: (v: string[]) => void; hint?: string; subtitle?: string; count?: boolean; className?: string }) {
  return (
    <section className={cn("surface space-y-3 card-pad", className)}>
      <div className="flex items-center gap-3">
        <span className="grid h-10 w-10 place-items-center rounded-xl bg-primary-soft text-primary"><FileText className="h-5 w-5" /></span>
        <div className="flex-1"><h2 className="text-[15px] font-bold">Select document(s)</h2>{subtitle && <p className="text-[13px] text-muted-foreground">{subtitle}</p>}</div>
        {count && <span className="rounded-full bg-primary-soft px-3 py-1 text-xs font-bold text-primary" aria-live="polite">{value.length} selected</span>}
      </div>
      <MultiDocSelect docs={docs} value={value} onChange={onChange} placeholder={docs.length ? "Select document…" : "No documents ready yet"} />
      {hint && <p role="alert" className="text-sm font-medium text-destructive">{hint}</p>}
    </section>
  );
}

export type Feature = [LucideIcon, string, string, string]; // icon, colour, title, text
/** Three tiles under the hero; each one can start something. */
export function FeatureCards({ items, onPick }: { items: Feature[]; onPick?: (title: string) => void }) {
  return (
    <div className="grid gap-3 md:grid-cols-3">
      {items.map(([Icon, color, title, text]) => (
        <button key={title} onClick={() => onPick?.(title)} style={{ "--fc": color } as React.CSSProperties}
          className="flex items-center gap-4 rounded-xl border bg-card p-4 text-left transition-all hover:-translate-y-0.5 hover:border-[var(--fc)] hover:shadow-card">
          <i className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-[color-mix(in_srgb,var(--fc)_14%,transparent)] text-[var(--fc)]"><Icon className="h-6 w-6" /></i>
          <div><b className="block text-sm">{title}</b><span className="text-[13px] text-muted-foreground">{text}</span></div>
        </button>
      ))}
    </div>
  );
}

// eslint-disable-next-line @next/next/no-img-element
export const Art = ({ src, className }: { src: string; className?: string }) => <img className={cn("pointer-events-none select-none", className)} src={src} alt="" aria-hidden draggable={false} />;
