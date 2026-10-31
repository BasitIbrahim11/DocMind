"use client";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, CircleSlash, Cpu, Download, Loader2, PlugZap, type LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import type { ModelInfo, ModelState } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useSession } from "@/providers/session-provider";
import { useWorkspace } from "@/providers/workspace-provider";

export const STATE_META: Record<ModelState, { label: string; dot: string; tone: "success" | "info" | "warning" | "destructive" | "default"; icon: LucideIcon }> = {
  ready: { label: "Ready", dot: "bg-emerald-400", tone: "success", icon: CheckCircle2 },
  idle: { label: "Standing by", dot: "bg-emerald-400/70", tone: "success", icon: CheckCircle2 },
  loading: { label: "Loading…", dot: "bg-sky-400 animate-pulse", tone: "info", icon: Loader2 },
  downloading: { label: "Downloading", dot: "bg-sky-400 animate-pulse", tone: "info", icon: Download },
  missing: { label: "Not downloaded", dot: "bg-amber-400", tone: "warning", icon: Download },
  unreachable: { label: "Unreachable", dot: "bg-red-400", tone: "destructive", icon: PlugZap },
  not_installed: { label: "Not installed", dot: "bg-amber-400", tone: "warning", icon: AlertTriangle },
  no_gpu: { label: "No GPU", dot: "bg-amber-400", tone: "warning", icon: Cpu },
  disabled: { label: "AI off", dot: "bg-slate-400", tone: "default", icon: CircleSlash },
  error: { label: "Error", dot: "bg-red-400", tone: "destructive", icon: AlertTriangle },
};

export const backendLabel = (b: ModelInfo["backend"]) => (b === "ollama" ? "Ollama" : "Local");
export const modelLabel = (m: ModelInfo) => [m.model ?? "No model", m.backend === "local" && m.quantization && m.quantization !== "none" ? m.quantization.replace("bit", "-bit") : null].filter(Boolean).join(" · ");

/** The active model as the backend really reports it: which model and backend, its state, whether it reads images, precision and device. */
export function ModelSummary({ m }: { m: ModelInfo }) {
  const meta = STATE_META[m.state];
  const Icon = meta.icon;
  const rows: [string, string][] = [
    ["Backend", backendLabel(m.backend)], ["Model", m.model ?? "None selected"], ["Vision", m.vision ? "Reads page images and charts" : "Text only"],
    ["Precision", m.backend === "local" ? (m.quantization ? (m.quantization === "none" ? "bf16" : m.quantization.replace("bit", "-bit NF4")) : "Chosen when loaded") : m.quantization ?? "—"],
    ["Device", m.device ?? (m.backend === "ollama" ? "Managed by Ollama" : "—")],
  ];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Badge variant={meta.tone} className="gap-1.5 px-3 py-1 text-[13px]"><Icon className={cn("h-3.5 w-3.5", (m.state === "loading" || m.state === "downloading") && "animate-spin")} />{meta.label}{m.state === "downloading" && m.progress != null ? ` ${Math.round(m.progress * 100)}%` : ""}</Badge>
        <span className="min-w-0 flex-1 basis-64 text-sm text-muted-foreground">{m.detail}</span>
      </div>
      {m.state === "downloading" && m.progress != null && <Progress value={m.progress * 100} className="h-1.5" aria-label="Model download progress" />}
      <dl className="grid gap-x-6 gap-y-2 text-[13px] sm:grid-cols-2">{rows.map(([k, v]) => <div key={k} className="flex justify-between gap-3 border-b border-dashed py-1.5"><dt className="text-muted-foreground">{k}</dt><dd className="truncate text-right font-semibold" title={v}>{v}</dd></div>)}</dl>
      {m.error && <p className="text-xs text-destructive">Last error: {m.error}</p>}
    </div>
  );
}

/** Shown under the top bar whenever the AI can't answer right now, with the real reason and what to do about it. */
export function ModelBanner() {
  const { status } = useWorkspace();
  const { user } = useSession();
  const m = status?.llm;
  if (!m || m.state === "ready" || m.state === "idle") return null;
  const meta = STATE_META[m.state];
  const Icon = meta.icon;
  const admin = user?.role === "admin";
  const tone = { success: "", info: "border-info/30 bg-info-soft text-info", warning: "border-warning/30 bg-warning-soft text-warning", destructive: "border-destructive/30 bg-destructive-soft text-destructive", default: "bg-muted text-muted-foreground" }[meta.tone];
  const basic = m.state === "loading" ? "" : " Answers use basic extractive mode until the model is available; indexing and search keep working.";
  return (
    <div role="status" className={cn("flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b px-4 py-2.5 text-sm font-medium md:px-7", tone)}>
      <Icon className={cn("h-4 w-4 shrink-0", m.state === "loading" && "animate-spin")} />
      <span className="min-w-0 flex-1 basis-72">{m.detail}{basic}</span>
      {m.state === "downloading" && m.progress != null && <Progress value={m.progress * 100} className="h-1.5 w-40 bg-black/10" aria-label="Model download progress" />}
      {admin && m.state !== "loading" && m.state !== "disabled" && <Link href="/settings#model" className="font-bold underline underline-offset-2">Model settings</Link>}
    </div>
  );
}
