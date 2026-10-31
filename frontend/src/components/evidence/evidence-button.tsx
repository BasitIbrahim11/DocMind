"use client";
import { ScanSearch } from "lucide-react";
import type { EvidenceItem, Side } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/providers/workspace-provider";

const SIDE = { A: "border-violet-500/40 bg-violet-500/10 text-violet-600 hover:bg-violet-600 hover:text-white dark:text-violet-300", B: "border-info/40 bg-info-soft text-info hover:bg-info hover:text-white" };

/** The one way to open source evidence: opens the full-screen viewer at `items[start]` (page, highlighted text/regions). */
export function EvidenceButton({ items, start = 0, side, label = "Evidence", className }: { items: EvidenceItem[]; start?: number; side?: Side; label?: string; className?: string }) {
  const { openEvidence } = useWorkspace();
  const it = items[start];
  if (!it) return null;
  return (
    <button type="button" onClick={() => openEvidence(items, start)} aria-label={`${label}: ${it.doc_name}, page ${it.page}`} title={it.quote ? `“${it.quote.slice(0, 160)}”` : `Open page ${it.page}`}
      className={cn("inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-xs font-bold transition-colors",
        side ? SIDE[side] : "border-primary/30 bg-primary-soft text-primary hover:bg-primary hover:text-primary-foreground", className)}>
      <ScanSearch className="h-3.5 w-3.5" />{side && <b className="font-extrabold">{side}</b>}{label}
    </button>
  );
}
