import { Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { fmtSize } from "@/lib/format";
import type { DocRow } from "@/lib/types";

const eta = (s: number) => (s < 1.5 ? "a moment" : s < 90 ? `${Math.round(s)}s` : `${Math.round(s / 60)} min`);

/** Real-time state of one document: bytes sent while uploading, the actual pipeline stage while indexing, then AI-analysis state. */
export function StatusCell({ d }: { d: DocRow }) {
  if (d.status === "uploading") {
    const left = d.speed > 0 ? (d.size - d.loaded) / d.speed : 0;
    return (
      <div className="w-44 space-y-1" aria-live="polite">
        <Progress value={d.pct * 100} className="h-1.5" aria-label="Upload progress" />
        <small className="block text-xs text-muted-foreground">{d.pct >= 1 ? "Saving…" : `${fmtSize(d.loaded) || "0 KB"} of ${fmtSize(d.size)} · ${(d.speed / 1048576).toFixed(1)} MB/s · ${eta(left)} left`}</small>
      </div>
    );
  }
  if (d.status === "processing") return (
    <div className="w-44 space-y-1" aria-live="polite">
      <Progress value={Math.max(d.progress * 100, 3)} className="h-1.5" aria-label="Indexing progress" />
      <small className="flex items-center justify-between gap-2 text-xs text-muted-foreground"><span className="truncate">{d.stage || "Processing"}</span><b className="tabular-nums text-foreground">{Math.round(d.progress * 100)}%</b></small>
    </div>
  );
  if (d.status === "error") return <Badge variant="destructive" title={d.error ?? undefined}>Error</Badge>;
  if (d.enriching) return (
    <div className="space-y-1">
      <Badge variant="success">Ready</Badge>
      <small className="flex items-center gap-1.5 text-xs text-primary"><Loader2 className="h-3 w-3 animate-spin" /><span className="max-w-[150px] truncate">{d.stage}</span></small>
    </div>
  );
  if (d.enrich_pending) return (
    <div className="space-y-1">
      <Badge variant="success">Ready</Badge>
      <small className="block text-xs text-muted-foreground" title="Search, Q&A and extraction already work. The AI summary and figure analysis start as soon as the model is available.">AI analysis pending</small>
    </div>
  );
  return <Badge variant="success">Ready</Badge>;
}
