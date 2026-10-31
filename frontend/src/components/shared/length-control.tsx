"use client";
import { cn } from "@/lib/utils";
import type { Length } from "@/lib/types";

const OPTIONS: [Length, string][] = [["short", "Short"], ["balanced", "Balanced"], ["detailed", "Detailed"]];

/** Short · Balanced · Detailed. Used for answer length, executive-summary length and figure-analysis depth. */
export function LengthControl({ value, onChange, label, hints, disabled, className }: {
  value: Length; onChange: (v: Length) => void; label: string; hints?: Partial<Record<Length, string>>; disabled?: boolean; className?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cn("inline-flex rounded-xl border bg-muted/60 p-0.5", disabled && "opacity-60", className)}>
      {OPTIONS.map(([v, text]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} disabled={disabled} title={hints?.[v]} onClick={() => onChange(v)}
          className={cn("rounded-[10px] px-3 py-1.5 text-[13px] font-semibold transition-all", value === v ? "bg-card text-primary shadow-card" : "text-muted-foreground hover:text-foreground")}>{text}</button>
      ))}
    </div>
  );
}
