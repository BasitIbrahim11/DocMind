"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Boxes, CheckCircle2, Cpu, Download, FlaskConical, HardDrive, Loader2, Power, PowerOff, RefreshCw, Server, XCircle, Zap } from "lucide-react";
import { toast } from "sonner";
import { SectionCard } from "@/components/shared/page";
import { STATE_META } from "@/components/shared/model-status";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { api, post, put } from "@/lib/api";
import { fmtBytes } from "@/lib/format";
import type { AdminSettings, ModelsOverview, SelfTest } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/providers/workspace-provider";

const gb = (mb: number) => (mb / 1024).toFixed(1);

function GpuBar({ m }: { m: ModelsOverview }) {
  const g = m.gpu;
  if (!g) return <p className="text-sm text-muted-foreground">No NVIDIA GPU detected.</p>;
  const local = m.local.state === "ready" ? m.local.vram_mb : 0, ollama = m.ollama.vram_mb;
  const other = Math.max(0, g.used_mb - local - ollama);
  const seg = (mb: number) => `${(mb / g.total_mb) * 100}%`;
  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm"><b>{g.name}</b><span className="text-muted-foreground">{gb(g.used_mb)} of {gb(g.total_mb)} GB in use · {gb(g.free_mb)} GB free</span></div>
      <div className="flex h-3 overflow-hidden rounded-full bg-secondary" role="img" aria-label={`GPU memory: ${gb(g.used_mb)} of ${gb(g.total_mb)} GB used`}>
        <i className="bg-primary transition-all duration-500" style={{ width: seg(local) }} title="Local model" />
        <i className="bg-orange-500 transition-all duration-500" style={{ width: seg(ollama) }} title="Ollama" />
        <i className="bg-slate-400 transition-all duration-500" style={{ width: seg(other) }} title="Other applications" />
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-primary" />Local model {local ? gb(local) + " GB" : "—"}</span>
        <span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-orange-500" />Ollama {ollama ? gb(ollama) + " GB" : "—"}</span>
        <span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-slate-400" />Other apps &amp; desktop {gb(other)} GB</span>
      </div>
    </div>
  );
}

function BackendCard({ active, icon: Icon, title, subtitle, state, detail, children, footer }: {
  active: boolean; icon: typeof Cpu; title: string; subtitle: string; state: keyof typeof STATE_META; detail?: string; children?: React.ReactNode; footer: React.ReactNode;
}) {
  const meta = STATE_META[state];
  return (
    <div className={cn("flex flex-col gap-3 rounded-xl border-2 p-4 transition-colors", active ? "border-primary bg-primary-soft/40" : "border-border bg-card")}>
      <div className="flex items-start gap-3">
        <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-xl", active ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}><Icon className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1"><b className="block text-[15px] leading-tight">{title}</b><small className="text-xs text-muted-foreground">{subtitle}</small></div>
        {active ? <Badge variant="primary"><CheckCircle2 className="h-3 w-3" />Active</Badge> : <Badge variant="outline">Inactive</Badge>}
      </div>
      <div className="flex items-start gap-2 text-[13px]">
        <Badge variant={meta.tone} className="shrink-0">{state === "loading" || state === "downloading" ? <Loader2 className="h-3 w-3 animate-spin" /> : null}{meta.label}</Badge>
        {detail && <span className="text-muted-foreground">{detail}</span>}
      </div>
      {children}
      <div className="mt-auto flex flex-wrap gap-2 pt-1">{footer}</div>
    </div>
  );
}

/** Administrators only: both inference backends with their real health, GPU memory, switching and a live inference test. */
export function ModelPanel() {
  const { refresh } = useWorkspace();
  const [m, setM] = useState<ModelsOverview | null>(null);
  const [busy, setBusy] = useState("");
  const [url, setUrl] = useState("");
  const [model, setModel] = useState("");
  const [test, setTest] = useState<SelfTest | null>(null);
  const [testing, setTesting] = useState(false);
  const editing = useRef(false);

  const load = useCallback(async () => {
    const d = await api<ModelsOverview>("/models");
    setM(d);
    if (!editing.current) { setUrl(d.ollama.url); setModel(d.ollama.selected ?? ""); }
  }, []);
  useEffect(() => { void load().catch(() => {}); }, [load]);
  const transient = m?.state.state === "loading" || m?.local.weights.downloading || m?.local.state === "loading";
  useEffect(() => { const t = setInterval(() => void load().catch(() => {}), transient ? 2000 : 6000); return () => clearInterval(t); }, [load, transient]);

  const run = async (label: string, fn: () => Promise<unknown>, ok?: string) => {
    setBusy(label);
    try { await fn(); await load(); void refresh(); if (ok) toast.success(ok); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Failed"); }
    setBusy("");
  };
  const select = (backend: "local" | "ollama") => run("select-" + backend, () => post("/models/select", { backend, ...(backend === "ollama" ? { ollama_model: model || undefined, ollama_url: url } : {}) }),
    backend === "ollama" ? "Switched to Ollama — the local model was unloaded from the GPU" : "Switched to the local model — Ollama's GPU memory was released");
  const runTest = async () => {
    setTesting(true); setTest(null);
    try { setTest(await post<SelfTest>("/models/test")); } catch (e) { setTest({ ok: false, backend: m?.active ?? "", error: e instanceof Error ? e.message : "Test failed" }); }
    setTesting(false); void load();
  };

  if (!m) return <SectionCard icon={Cpu} tint="blue" title="Model & GPU"><p className="text-sm text-muted-foreground">Checking the models…</p></SectionCard>;
  const L = m.local, O = m.ollama, localActive = m.active === "local", w = L.weights;
  const localState = (localActive && m.state.state === "no_gpu" ? "no_gpu" : !L.supported ? "no_gpu" : L.state) as keyof typeof STATE_META;
  const ollamaState = (!O.reachable ? "unreachable" : !O.selected || !O.models.some((x) => x.name === O.selected) ? "not_installed" : O.models.find((x) => x.name === O.selected)!.loaded ? "ready" : "idle") as keyof typeof STATE_META;
  const chosen = O.models.find((x) => x.name === model);
  const dirtyOllama = url !== O.url || model !== (O.selected ?? "");

  return (
    <SectionCard id="model" icon={Cpu} tint="blue" title="Model & GPU" description="Administrators only — exactly one model runs at a time; switching frees the other one's GPU memory first." bodyClassName="space-y-6"
      action={<Button variant="ghost" size="icon" onClick={() => void load()} aria-label="Refresh model status"><RefreshCw /></Button>}>
      <GpuBar m={m} />

      <div className="grid gap-4 lg:grid-cols-2">
        <BackendCard active={localActive} icon={Boxes} title="Qwen3-VL-8B-Instruct" subtitle="Hugging Face transformers · runs in this server" state={localState}
          detail={localActive ? m.state.detail : w.present ? "Weights on disk; loads on first use." : w.downloading ? "Downloading the model weights…" : "Weights not downloaded."}
          footer={<>
            {!localActive && <Button size="sm" disabled={!!busy || !L.supported} onClick={() => select("local")}><Zap />{busy === "select-local" ? "Switching…" : "Use local model"}</Button>}
            {localActive && L.state !== "ready" && w.present && <Button size="sm" variant="secondary" disabled={!!busy || L.state === "loading"} onClick={() => run("load", () => post("/models/load"))}><Power />Load now</Button>}
            {localActive && L.state === "ready" && <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => run("unload", () => post("/models/unload"), "Unloaded from the GPU")}><PowerOff />Unload</Button>}
            {!w.present && !w.downloading && <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => run("download", () => post("/models/download"), "Download started")}><Download />Download weights</Button>}
          </>}>
          {(w.downloading || (!w.present && w.bytes > 0)) && (
            <div className="space-y-1.5"><div className="h-2 overflow-hidden rounded-full bg-secondary"><i className="block h-full rounded-full bg-primary transition-all" style={{ width: `${Math.round((w.progress ?? 0) * 100)}%` }} /></div>
              <small className="text-xs text-muted-foreground">{fmtBytes(w.bytes)}{w.total ? ` of ${fmtBytes(w.total)}` : ""}{w.error ? ` · retrying (${w.error.slice(0, 60)})` : ""}</small></div>
          )}
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-[13px]">
            <dt className="text-muted-foreground">Precision</dt><dd className="font-semibold">{L.quantization ? (L.quantization === "none" ? "bf16" : L.quantization.replace("bit", "-bit NF4")) : "auto (4-bit on ≤ 22 GB cards)"}</dd>
            <dt className="text-muted-foreground">GPU memory</dt><dd className="font-semibold">{L.state === "ready" ? gb(L.vram_mb) + " GB" : "—"}</dd>
            <dt className="text-muted-foreground">Speed</dt><dd className="font-semibold">{L.stats.requests ? `${L.stats.last_tps} tok/s · ${L.stats.requests} requests` : "—"}</dd>
          </dl>
          {L.error && <p className="text-xs text-destructive">{L.error}</p>}
        </BackendCard>

        <BackendCard active={!localActive} icon={Server} title="Ollama" subtitle={`${O.url}${O.version ? " · v" + O.version : ""}`} state={ollamaState}
          detail={!O.reachable ? O.error ?? "Not reachable." : O.selected ? undefined : "No vision model installed — run: ollama pull qwen3-vl:8b"}
          footer={<>
            {(localActive || dirtyOllama) && <Button size="sm" disabled={!!busy || !url} onClick={() => select("ollama")}><Zap />{busy === "select-ollama" ? "Switching…" : localActive ? "Use Ollama" : "Apply"}</Button>}
            {!localActive && O.selected && !chosen?.loaded && !dirtyOllama && <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => run("load", () => post("/models/load"))}><Power />Load now</Button>}
            {!localActive && O.vram_mb > 0 && !dirtyOllama && <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => run("unload", () => post("/models/unload"), "Ollama's model unloaded")}><PowerOff />Unload</Button>}
          </>}>
          <div className="grid gap-3">
            <div className="space-y-1.5"><Label htmlFor="ollama-url">Server URL</Label>
              <Input id="ollama-url" value={url} onFocus={() => { editing.current = true; }} onBlur={() => { editing.current = false; }} onChange={(e) => setUrl(e.target.value)} placeholder="http://localhost:11434" /></div>
            <div className="space-y-1.5"><Label>Model</Label>
              <Select value={model || undefined} onValueChange={setModel} disabled={!O.models.length}>
                <SelectTrigger><span className="flex min-w-0 items-center gap-2"><SelectValue placeholder={O.reachable ? "No models installed" : "Server unreachable"} /></span></SelectTrigger>
                <SelectContent>{O.models.map((x) => (
                  <SelectItem key={x.name} value={x.name}>{x.name} <span className="text-muted-foreground">· {x.size_gb} GB{x.vision ? " · vision" : " · text only"}{x.thinking ? " · thinking" : ""}</span></SelectItem>))}</SelectContent>
              </Select></div>
          </div>
          {chosen && (
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-[13px]">
              <dt className="text-muted-foreground">Capabilities</dt><dd className="flex flex-wrap gap-1">{chosen.vision ? <Badge variant="success">vision</Badge> : <Badge variant="warning">text only</Badge>}{chosen.thinking && <Badge variant="info">thinking (suppressed)</Badge>}</dd>
              <dt className="text-muted-foreground">Quantization</dt><dd className="font-semibold">{chosen.quantization ?? "—"} {chosen.params ? `· ${chosen.params}` : ""}</dd>
              <dt className="text-muted-foreground">GPU memory</dt><dd className="font-semibold">{chosen.loaded ? gb(chosen.vram_mb) + " GB" : "not loaded"}</dd>
              <dt className="text-muted-foreground">Speed</dt><dd className="font-semibold">{O.stats.requests ? `${O.stats.last_tps} tok/s · ${O.stats.requests} requests` : "—"}</dd>
            </dl>
          )}
          {chosen && !chosen.vision && <p className="text-xs text-warning">This model can&apos;t read images: charts, scans and page images won&apos;t be sent to it.</p>}
        </BackendCard>
      </div>

      <div className="rounded-xl border bg-muted/40 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <FlaskConical className="h-5 w-5 text-primary" />
          <div className="min-w-[220px] flex-1"><b className="block text-sm">Test inference</b><small className="text-xs text-muted-foreground">Runs a real generation on the active backend: the model must read a word rendered into an image.</small></div>
          <Button variant="secondary" disabled={testing || !m.state.usable} onClick={runTest}>{testing ? <Loader2 className="animate-spin" /> : <FlaskConical />}{testing ? "Running…" : "Run test"}</Button>
        </div>
        {test && (
          <div role="status" className={cn("mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 rounded-lg border px-3.5 py-2.5 text-sm", test.ok ? "border-success/30 bg-success-soft" : "border-destructive/30 bg-destructive-soft")}>
            {test.ok ? <CheckCircle2 className="h-4 w-4 text-success" /> : <XCircle className="h-4 w-4 text-destructive" />}
            {test.ok ? (<><span><b>{test.backend === "ollama" ? "Ollama" : "Local"}</b> answered “{test.answer}”</span>
              <span className={test.vision_ok ? "text-success" : "text-warning"}>{test.vision_ok ? "✓ read the image" : "did not read the image correctly"}</span>
              <span className="text-muted-foreground">{test.latency_s}s · {test.tokens_per_s} tok/s</span></>) : <span className="text-destructive">{test.error}</span>}
          </div>
        )}
      </div>
    </SectionCard>
  );
}

/** Server-wide limits and processing options. */
export function ProcessingPanel() {
  const { refresh } = useWorkspace();
  const [s, setS] = useState<AdminSettings | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { void api<AdminSettings>("/settings").then(setS); }, []);
  if (!s) return null;
  const set = <K extends keyof AdminSettings>(k: K, v: AdminSettings[K]) => { setS({ ...s, [k]: v }); setSaved(false); };
  const save = async () => {
    setBusy(true);
    try { setS(await put<AdminSettings>("/settings", s)); setSaved(true); void refresh(); } catch (e) { toast.error(e instanceof Error ? e.message : "Could not save"); }
    setBusy(false);
  };
  return (
    <SectionCard icon={HardDrive} tint="purple" title="Processing & limits" description="Server-wide options for every user."
      action={<Button size="sm" disabled={busy} onClick={save}>{saved ? "Saved ✓" : busy ? "Saving…" : "Save"}</Button>}>
      <div className="grid gap-x-8 gap-y-5 md:grid-cols-2">
        <div className="space-y-4">
          <label className="flex items-center justify-between gap-3 text-sm font-medium">Use the AI model for reasoning<Switch checked={!s.llm_disable} onCheckedChange={(v) => set("llm_disable", !v)} /></label>
          <label className="flex items-center justify-between gap-3 text-sm font-medium">Send page and chart images to the model (vision)<Switch checked={s.llm_vision} onCheckedChange={(v) => set("llm_vision", v)} /></label>
          <div className="space-y-1.5"><Label>Evidence threshold — {s.min_evidence.toFixed(2)}</Label>
            <input type="range" min="0" max="0.6" step="0.02" value={s.min_evidence} onChange={(e) => set("min_evidence", parseFloat(e.target.value))} className="w-full accent-[hsl(var(--primary))]" />
            <small className="block text-xs text-muted-foreground">Used only without a model: higher values make DocMind refuse more often.</small></div>
        </div>
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5"><Label>Visual token budget</Label><Input type="number" min={256} max={2048} step={128} value={s.max_image_tokens} onChange={(e) => set("max_image_tokens", parseInt(e.target.value || "1024", 10))} /><small className="block text-[11px] text-muted-foreground">Per image. Lower = less VRAM, faster.</small></div>
            <div className="space-y-1.5"><Label>Max upload (MB)</Label><Input type="number" min={1} max={2000} value={s.max_upload_mb} onChange={(e) => set("max_upload_mb", parseInt(e.target.value || "100", 10))} /></div>
          </div>
          <div className="space-y-1.5"><Label>OCR engine</Label>
            <Select value={s.ocr_engine} onValueChange={(v) => set("ocr_engine", v)}><SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="auto">Auto — RapidOCR, model for low-confidence pages</SelectItem><SelectItem value="rapidocr">RapidOCR only (fastest)</SelectItem><SelectItem value="vlm">Vision model only (slowest)</SelectItem></SelectContent></Select></div>
          <ul className="space-y-1.5 text-[13px]">
            <li className="flex justify-between"><span className="text-muted-foreground">Embeddings</span><Badge>{s.embeddings}</Badge></li>
            <li className="flex justify-between"><span className="text-muted-foreground">Data folder</span><code className="max-w-[240px] truncate rounded bg-muted px-1.5 text-xs">{s.data_dir}</code></li>
          </ul>
        </div>
      </div>
    </SectionCard>
  );
}
