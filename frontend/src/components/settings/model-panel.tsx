"use client";
import { useCallback, useEffect, useState } from "react";
import { Cpu, Loader2, Power, PowerOff } from "lucide-react";
import { toast } from "sonner";
import { SectionHead } from "@/components/shared/section";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api, post, put } from "@/lib/api";
import type { AdminSettings } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/providers/workspace-provider";

const gb = (mb: number) => (mb / 1024).toFixed(1);

/** Administrators only: the model DocMind runs for everyone on this server. */
export function ModelPanel() {
  const { refresh, status } = useWorkspace();
  const [s, setS] = useState<AdminSettings | null>(null);
  const [form, setForm] = useState<Partial<AdminSettings> & { llm_api_key?: string }>({});
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [test, setTest] = useState<{ ok: boolean; base_url: string; models: string[]; error?: string } | null>(null);

  const load = useCallback(() => api<AdminSettings>("/settings").then((d) => {
    setS(d);
    setForm((f) => (Object.keys(f).length ? f : { llm_base_url: d.llm_base_url, llm_model: d.llm_model, llm_api_key: "", llm_vision: d.llm_vision, llm_disable: d.llm_disable, min_evidence: d.min_evidence, max_upload_mb: d.max_upload_mb, max_image_tokens: d.max_image_tokens, ocr_engine: d.ocr_engine }));
  }), []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (s?.engine.state !== "loading") return; const t = setInterval(load, 2000); return () => clearInterval(t); }, [s?.engine.state, load]);

  type Form = typeof form;
  const set = <K extends keyof Form>(k: K, v: Form[K]) => { setForm((f) => ({ ...f, [k]: v })); setSaved(false); };
  const save = async () => {
    setBusy(true);
    try { await put("/settings", form); await load(); setSaved(true); void refresh(); } catch (e) { toast.error(e instanceof Error ? e.message : "Could not save"); }
    setBusy(false);
  };
  const engine = async (action: "load" | "unload") => { setBusy(true); try { await post(`/engine/${action}`); await load(); void refresh(); } catch (e) { toast.error(e instanceof Error ? e.message : "Failed"); } setBusy(false); };
  const probe = async () => {
    setBusy(true);
    const r = await post<NonNullable<typeof test>>("/settings/test", { base_url: form.llm_base_url, api_key: form.llm_api_key || null }).catch((e) => ({ ok: false, base_url: form.llm_base_url || "", models: [] as string[], error: e.message }));
    setTest(r);
    if (r.ok && r.models.length && !r.models.includes(form.llm_model || "")) set("llm_model", r.models.find((m) => /vl/i.test(m)) || r.models[0]);
    setBusy(false);
  };

  if (!s) return <Card><CardContent><p className="text-sm text-muted-foreground">Loading model settings…</p></CardContent></Card>;
  const e = s.engine, remote = !!form.llm_base_url, vramPct = e.vram.total_mb ? Math.round((e.vram.used_mb / e.vram.total_mb) * 100) : 0;
  const stateBadge = remote ? <Badge variant="info">Remote endpoint</Badge> : e.state === "ready" ? <Badge variant="success">Loaded · {e.quantization === "none" ? "bf16" : e.quantization}</Badge>
    : e.state === "loading" ? <Badge variant="primary"><Loader2 className="h-3 w-3 animate-spin" />Loading…</Badge> : e.state === "error" ? <Badge variant="destructive">Error</Badge>
    : e.supported ? <Badge>Not loaded</Badge> : <Badge variant="warning">No GPU</Badge>;
  return (
    <Card id="st-model"><CardContent className="space-y-6">
      <SectionHead icon={Cpu} tint="blue" title="Model & GPU" description="Administrators only — the model DocMind runs for everyone on this server." action={stateBadge} />
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4">
          <div className="space-y-3 rounded-xl border bg-muted/40 p-4">
            <div className="flex items-center justify-between"><div><b className="block text-sm">{s.model.model}</b><small className="text-xs text-muted-foreground">Hugging Face transformers · {e.device ?? (e.supported ? "cuda" : "no device")}</small></div>
              {e.state === "ready" ? <Button variant="secondary" size="sm" disabled={busy} onClick={() => engine("unload")}><PowerOff />Unload</Button> : <Button size="sm" disabled={busy || remote || !e.supported || e.state === "loading"} onClick={() => engine("load")}><Power />Load model</Button>}</div>
            {e.vram.total_mb > 0 && (
              <div className="space-y-1.5"><div className="flex justify-between text-xs text-muted-foreground"><span>{e.vram.gpu}</span><span>{gb(e.vram.used_mb)} / {gb(e.vram.total_mb)} GB</span></div>
                <div className="h-2 overflow-hidden rounded-full bg-secondary"><i className={cn("block h-full rounded-full", vramPct > 90 ? "bg-destructive" : vramPct > 75 ? "bg-warning" : "bg-primary")} style={{ width: vramPct + "%" }} /></div></div>
            )}
            {e.error && <p className="text-xs text-destructive">{e.error}</p>}
            {e.stats.requests > 0 && <p className="text-xs text-muted-foreground">{e.stats.requests} requests · {e.stats.tokens.toLocaleString()} tokens generated · last {e.stats.last_tps} tok/s</p>}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5"><Label>Visual token budget</Label><Input type="number" min={256} max={2048} step={128} value={form.max_image_tokens ?? 1024} onChange={(ev) => set("max_image_tokens", parseInt(ev.target.value || "1024", 10))} /><small className="block text-[11px] text-muted-foreground">Per image. Lower = less VRAM, faster.</small></div>
            <div className="space-y-1.5"><Label>OCR engine</Label>
              <Select value={form.ocr_engine} onValueChange={(v) => set("ocr_engine", v)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="auto">Auto (RapidOCR → VLM)</SelectItem><SelectItem value="rapidocr">RapidOCR only</SelectItem><SelectItem value="vlm">VLM only</SelectItem></SelectContent></Select></div>
          </div>
          <ul className="space-y-1.5 text-[13px]">
            <li className="flex justify-between"><span className="text-muted-foreground">Embeddings</span><Badge>{s.embeddings}</Badge></li>
            <li className="flex justify-between"><span className="text-muted-foreground">Vector search</span><Badge variant="success">{status?.vector_backend ?? "—"}</Badge></li>
            <li className="flex justify-between"><span className="text-muted-foreground">Data folder</span><code className="max-w-[240px] truncate rounded bg-muted px-1.5 text-xs">{s.data_dir}</code></li>
          </ul>
        </div>
        <div className="space-y-4">
          <label className="flex items-center justify-between gap-3 text-sm font-medium">Use the AI model for reasoning<Switch checked={!form.llm_disable} onCheckedChange={(v) => set("llm_disable", !v)} /></label>
          <label className="flex items-center justify-between gap-3 text-sm font-medium">Send page and chart images to the model (vision)<Switch checked={!!form.llm_vision} onCheckedChange={(v) => set("llm_vision", v)} /></label>
          <div className="space-y-1.5"><Label>Evidence threshold — {Number(form.min_evidence ?? 0).toFixed(2)}</Label><input type="range" min="0" max="0.6" step="0.02" value={form.min_evidence ?? 0.18} onChange={(ev) => set("min_evidence", parseFloat(ev.target.value))} className="w-full accent-[hsl(var(--primary))]" /><small className="block text-xs text-muted-foreground">Used only without a model: higher values make DocMind refuse more often.</small></div>
          <div className="space-y-1.5"><Label>Max upload size (MB)</Label><Input type="number" min={1} max={2000} value={form.max_upload_mb ?? 100} onChange={(ev) => set("max_upload_mb", parseInt(ev.target.value || "100", 10))} /></div>
          <details className="rounded-xl border p-4" open={remote}>
            <summary className="cursor-pointer text-sm font-semibold">Use a remote OpenAI-compatible server instead</summary>
            <div className="mt-3 space-y-3">
              <div className="space-y-1.5"><Label>Endpoint URL</Label><Input placeholder="http://localhost:8001/v1 — leave empty for the local model" value={form.llm_base_url ?? ""} onChange={(ev) => set("llm_base_url", ev.target.value)} /></div>
              <div className="space-y-1.5"><Label>API key {s.llm_api_key_set && <Badge className="ml-1">saved</Badge>}</Label><Input type="password" placeholder={s.llm_api_key_set ? "•••••••• (leave blank to keep)" : "Optional"} value={form.llm_api_key ?? ""} onChange={(ev) => set("llm_api_key", ev.target.value)} /></div>
              <div className="space-y-1.5"><Label>Model name</Label>
                {test?.models.length ? <Select value={form.llm_model} onValueChange={(v) => set("llm_model", v)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{test.models.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}</SelectContent></Select>
                  : <Input placeholder="Qwen/Qwen3-VL-8B-Instruct" value={form.llm_model ?? ""} onChange={(ev) => set("llm_model", ev.target.value)} />}</div>
              <Button variant="secondary" size="sm" disabled={busy} onClick={probe}>Test connection</Button>
              {test && (test.ok ? <p className="text-sm text-success">Connected to {test.base_url} — {test.models.length} model(s) found.</p> : <p className="text-sm text-destructive">Could not connect to {test.base_url}: {test.error}</p>)}
            </div>
          </details>
          <Button className="w-full" disabled={busy} onClick={save}>{saved ? "Saved ✓" : "Save model settings"}</Button>
        </div>
      </div>
    </CardContent></Card>
  );
}
