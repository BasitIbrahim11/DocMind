"use client";
import { Cpu, Database, HardDrive, ScanText, Server } from "lucide-react";
import { SectionCard } from "@/components/shared/page";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/providers/workspace-provider";

/** Administrators only: the backend as it really is — reachability, OCR, retrieval and embeddings. (GPU/CPU/RAM live under AI Models, storage under Storage.) */
export function BackendPanel() {
  const { status, offline } = useWorkspace();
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
    </SectionCard>
  );
}
