import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import type { DocRow } from "@/lib/types";

export function StatusCell({ d }: { d: DocRow }) {
  if (d.status === "uploading") return (
    <div className="w-32 space-y-1"><Progress value={d.pct * 100} className="h-1.5" /><small className="text-xs text-muted-foreground">Uploading {Math.round(d.pct * 100)}%</small></div>
  );
  if (d.status === "processing") return (
    <div className="w-32 space-y-1"><Progress value={Math.max(d.progress * 100, 4)} className="h-1.5" /><small className="block truncate text-xs text-muted-foreground">{d.stage || "Processing"}</small></div>
  );
  if (d.status === "error") return <Badge variant="destructive" title={d.error ?? undefined}>Error</Badge>;
  return <Badge variant="success" title={d.enriching ? d.stage : undefined}>{d.enriching ? "Ready · enriching" : "Ready"}</Badge>;
}
