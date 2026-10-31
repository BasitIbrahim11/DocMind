"use client";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, CircleSlash, Cpu, Download, Loader2, PlugZap, type LucideIcon } from "lucide-react";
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

/** One-line model status for the sidebar: a dot, the model, the backend and the real state. */
export function ModelLine({ m }: { m: ModelInfo }) {
  const meta = STATE_META[m.state];
  const precision = m.backend === "local" && m.quantization && m.quantization !== "none" ? ` · ${m.quantization.replace("bit", "-bit")}` : "";
  return (
    <div className="space-y-1" title={m.detail}>
      <div className="flex items-center gap-2 text-white">
        <span className={cn("h-2 w-2 shrink-0 rounded-full", meta.dot)} />
        <span className="truncate font-semibold">{m.model ?? "No model"}</span>
      </div>
      <div className="truncate pl-4 text-sidebar-muted">
        {backendLabel(m.backend)}{precision} · {meta.label}{m.state === "downloading" && m.progress != null ? ` ${Math.round(m.progress * 100)}%` : ""}
      </div>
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
