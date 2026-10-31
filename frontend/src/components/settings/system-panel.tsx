"use client";
import { Cpu, Database, HardDrive, ScanText, Server } from "lucide-react";
import { SectionCard } from "@/components/shared/page";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { fmtBytes } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/providers/workspace-provider";

const gb = (mb: number) => (mb / 1024).toFixed(1);

/** Administrators only: the backend as it really is — reachability, OCR, retrieval, embeddings, GPU memory and storage. */
export function BackendPanel() {
  const { status, offline, dash } = useWorkspace();
  const gpu = status?.gpu, storage = dash?.storage;
  const gpuPct = gpu ? Math.round((gpu.used_mb / gpu.total_mb) * 100) : 0;
  const emb = status?.embeddings;
  const rows: [typeof Server, string, React.ReactNode][] = [
    [Server, "API", <Badge key="a" variant={offline ? "destructive" : "success"}>{offline ? "Offline" : "Online"}</Badge>],
    [ScanText, "OCR engine", status?.ocr ?? "—"],
    [Database, "Retrieval index", status?.vector_backend ?? "—"],
    [Cpu, "Embeddings", emb ? <span key="e">{emb.model.split("/").pop()} · <b className={cn(emb.state === "ready" ? "text-success" : "text-warning")}>{emb.state}</b>{emb.device ? ` · ${emb.device}` : ""}</span> : "—"],
    [HardDrive, "Upload limit", status ? `${status.max_upload_mb} MB per file` : "—"],
  ];
  return (
    <SectionCard icon={Server} tint="blue" title="Backend" description="Live status of the server that processes your documents. Administrators only." bodyClassName="space-y-5">
      <ul className="grid gap-x-8 sm:grid-cols-2">{rows.map(([Icon, k, v]) => (
        <li key={k} className="flex items-center gap-3 border-b py-2.5 text-sm"><Icon className="h-4 w-4 shrink-0 text-primary" /><span className="flex-1 text-muted-foreground">{k}</span><span className="font-semibold">{v}</span></li>))}</ul>
      <div className="grid gap-5 md:grid-cols-2">
        <div className="space-y-1.5 rounded-xl border p-4">
          <div className="flex items-baseline justify-between text-sm"><b>GPU memory</b><span className="text-muted-foreground">{gpu ? `${gb(gpu.used_mb)} / ${gb(gpu.total_mb)} GB` : "No NVIDIA GPU"}</span></div>
          {gpu && <><Progress value={Math.max(gpuPct, 1.5)} className="h-2" indicatorClassName={gpuPct > 90 ? "bg-destructive" : gpuPct > 75 ? "bg-warning" : undefined} aria-label="GPU memory used" /><small className="text-xs text-muted-foreground">{gpu.name} · {gb(gpu.free_mb)} GB free</small></>}
        </div>
        <div className="space-y-1.5 rounded-xl border p-4">
          <div className="flex items-baseline justify-between text-sm"><b>Document storage</b><span className="text-muted-foreground">{storage ? `${fmtBytes(storage.used)}${storage.quota ? ` / ${fmtBytes(storage.quota)}` : ""}` : "—"}</span></div>
          {storage && storage.quota > 0 && <Progress value={Math.max(1.5, Math.min(100, (storage.used / storage.quota) * 100))} className="h-2" aria-label="Storage used" />}
          <small className="text-xs text-muted-foreground">Your account&apos;s documents and indexes</small>
        </div>
      </div>
    </SectionCard>
  );
}
