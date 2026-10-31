"use client";
import { useState } from "react";
import { Bell, Clock, Globe, Grid3x3, Home, LayoutList, List, Moon, Palette, Quote, RefreshCw, Settings as SettingsIcon, ShieldCheck, Sparkles, Sun, FileText, Info } from "lucide-react";
import { useConfirm } from "@/components/shared/confirm";
import { SectionHead } from "@/components/shared/section";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { ACCENTS, DEFAULT_PREFS } from "@/lib/prefs";
import type { Prefs } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useSession } from "@/providers/session-provider";
import { useWorkspace } from "@/providers/workspace-provider";
import { Page } from "@/components/shared/page";
import { ModelPanel, ProcessingPanel } from "./model-panel";

const LANDING = [["dashboard", "Dashboard"], ["documents", "Documents"], ["search", "Search"], ["insights", "Insights"], ["ask", "Ask & Reason"], ["visuals", "Visual Intelligence"], ["extract", "Extract"], ["compare", "Compare"], ["verify", "Verify Claims"], ["timeline", "Timeline"], ["privacy", "Privacy Scan"]] as const;
const CITE = [["inline", "Inline page references"], ["footnote", "Footnotes"], ["hidden", "Hidden"]] as const;
const MODES = [["concise", "Concise"], ["balanced", "Balanced"], ["analytical", "Analytical"]] as const;
const DELETE = [[0, "Never"], [7, "After 7 days"], [30, "After 30 days"], [90, "After 90 days"], [365, "After 1 year"]] as const;
const DENSITY = [["compact", "Compact"], ["default", "Default"], ["comfortable", "Comfortable"]] as const;
const NOTIFS: [keyof Prefs, string, string][] = [
  ["n_analysis", "Analysis completed", "Get notified when document analysis is ready."], ["n_extraction", "Extraction ready", "Get notified when data extraction is complete."],
  ["n_digest", "Weekly insights digest", "Receive a summary of your activity and insights."], ["n_security", "Security alerts", "Important updates about your account."],
  ["n_product", "Product updates", "Get notified about new features and improvements."],
];

function Row({ title, desc, children }: { title: string; desc: string; children: React.ReactNode }) {
  return <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3.5"><div className="min-w-[200px] flex-1"><b className="block text-sm">{title}</b><small className="text-[13px] text-muted-foreground">{desc}</small></div><div className="shrink-0">{children}</div></div>;
}
function Choice<T extends string | number>({ value, options, onChange, label, icon: Icon }: { value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void; label: string; icon?: typeof Home }) {
  return (
    <Select value={String(value)} onValueChange={(v) => onChange(options.find(([o]) => String(o) === v)![0])}>
      <SelectTrigger className="h-10 w-56" aria-label={label}><span className="flex items-center gap-2">{Icon && <Icon className="h-4 w-4 text-muted-foreground" />}<SelectValue /></span></SelectTrigger>
      <SelectContent>{options.map(([v, l]) => <SelectItem key={String(v)} value={String(v)}>{l}</SelectItem>)}</SelectContent>
    </Select>
  );
}
function Segmented<T extends string>({ value, options, onChange }: { value: T; options: [T, string, typeof Sun][]; onChange: (v: T) => void }) {
  return <div className="flex rounded-lg border p-0.5" role="group">{options.map(([v, l, Icon]) => <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)} className={cn("flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[13px] font-semibold transition-colors", value === v ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent")}><Icon className="h-4 w-4" />{l}</button>)}</div>;
}

export function Settings() {
  const { user } = useSession();
  const { prefs: d, setPrefs, refresh } = useWorkspace();
  const confirm = useConfirm();
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  // every change is applied and saved straight away; "Save changes" re-sends everything and confirms
  const commit = async (patch: Partial<Prefs>) => {
    setState("saving");
    await setPrefs(patch);
    if ("auto_delete_days" in patch) void refresh(); // documents may have just been auto-deleted
    setState("saved"); setTimeout(() => setState("idle"), 2200);
  };
  const set = <K extends keyof Prefs>(k: K) => async (v: Prefs[K]) => {
    if (k === "auto_delete_days" && (v as number) > 0 && !(await confirm({ title: "Delete old documents?", description: `Documents you uploaded more than ${v} days ago will be permanently deleted now, and older ones from then on.`, confirmLabel: "Enable auto-delete", destructive: true }))) return;
    void commit({ [k]: v } as Partial<Prefs>);
  };
  const sw = <K extends keyof Prefs>(k: K, label: string) => <Switch checked={d[k] as boolean} onCheckedChange={(v) => void set(k)(v as Prefs[K])} aria-label={label} />;
  const reset = async () => { if (await confirm({ title: "Reset all preferences?", description: "Every setting goes back to its default.", confirmLabel: "Reset" })) void commit({ ...DEFAULT_PREFS }); };

  return (
    <Page icon={SettingsIcon} title="Settings" description="Personalize DocMind — and, for administrators, manage the AI model and the GPU." width="max-w-6xl">
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <div className="space-y-5">
          <Card><CardContent className="divide-y">
            <SectionHead icon={SettingsIcon} title="Workspace preferences" description="Customize how you use and navigate DocMind." className="pb-4" />
            <Row title="Default landing page" desc="Choose which page to see after signing in."><Choice icon={Home} label="Default landing page" value={d.landing} options={LANDING} onChange={set("landing")} /></Row>
            <Row title="Default document view" desc="Choose how documents are displayed."><Segmented value={d.doc_view} onChange={set("doc_view")} options={[["grid", "Grid", Grid3x3], ["list", "List", List]]} /></Row>
            <Row title="Language" desc="Choose your preferred language."><Choice icon={Globe} label="Language" value={d.language} options={[["en", "English"]]} onChange={set("language")} /></Row>
            <Row title="Theme" desc="Choose how DocMind looks on your device."><Segmented value={d.theme} onChange={set("theme")} options={[["light", "Light", Sun], ["dark", "Dark", Moon]]} /></Row>
            <Row title="Show recent activity on dashboard" desc="Display latest document activity and insights.">{sw("show_activity", "Show recent activity")}</Row>
            <Row title="Remember last selected document" desc="Return to your last selection in every tool.">{sw("remember_selection", "Remember selection")}</Row>
            <Row title="Open citations in a new tab" desc="Keep the current page and open the full viewer in a new tab.">{sw("links_new_tab", "Open citations in a new tab")}</Row>
          </CardContent></Card>
          <Card><CardContent className="divide-y">
            <SectionHead icon={Sparkles} tint="purple" title="AI & document experience" description="Tailor how DocMind analyses and presents your documents." className="pb-4" />
            <Row title="Use AI-generated summaries" desc="Automatically generate key summaries for your documents.">{sw("ai_summaries", "AI summaries")}</Row>
            <Row title="Suggest follow-up questions" desc="Get relevant questions after each answer.">{sw("followups", "Follow-ups")}</Row>
            <Row title="Visual intelligence for charts and figures" desc="Analyse and explain charts, graphs and images.">{sw("visual_ai", "Visual intelligence")}</Row>
            <Row title="Auto-detect document type" desc="Identify document type (research paper, invoice, …).">{sw("auto_detect", "Auto-detect type")}</Row>
            <Row title="Citation style" desc="Choose how sources are cited in answers."><Choice icon={Quote} label="Citation style" value={d.citation_style} options={CITE} onChange={set("citation_style")} /></Row>
            <Row title="Answer mode" desc="Choose the style of AI responses."><Choice icon={FileText} label="Answer mode" value={d.answer_mode} options={MODES} onChange={set("answer_mode")} /></Row>
            <Row title="Response detail level" desc="Control the length and depth of AI responses.">
              <div className="w-56"><input type="range" min={0} max={2} step={1} value={d.detail} aria-label="Response detail level" onChange={(e) => void set("detail")(Number(e.target.value) as Prefs["detail"])} className="w-full accent-[hsl(var(--primary))]" />
                <div className="flex justify-between text-[11px] text-muted-foreground"><span>Concise</span><span>Balanced</span><span>Detailed</span></div></div>
            </Row>
          </CardContent></Card>
        </div>
        <div className="space-y-5">
          <Card><CardContent className="divide-y">
            <SectionHead icon={ShieldCheck} tint="green" title="Privacy & data" description="Manage your data and privacy preferences." className="pb-4" />
            <Row title="Store activity history" desc="Keep a history of what you did (dashboard feed).">{sw("store_history", "Store history")}</Row>
            <Row title="Save chat history" desc="Keep your conversations with AI on this device.">{sw("save_chat", "Save chat history")}</Row>
            <Row title="Allow document previews" desc="Show page thumbnails in the library.">{sw("previews", "Previews")}</Row>
            <Row title="Auto-delete files after" desc="Automatically remove documents from your account."><Choice icon={Clock} label="Auto-delete files after" value={d.auto_delete_days} options={DELETE} onChange={set("auto_delete_days")} /></Row>
            <div className="flex gap-3 pt-4 text-[13px] text-muted-foreground"><Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" /><p><b className="text-foreground">Your documents are processed on this server only.</b> With the local model nothing is sent to a third party. You can delete them at any time.</p></div>
          </CardContent></Card>
          <Card><CardContent className="divide-y">
            <SectionHead icon={Palette} tint="orange" title="Appearance" description="Personalize the look and feel of DocMind." className="pb-4" />
            <Row title="Accent color" desc="Choose your preferred accent color.">
              <div className="flex gap-2" role="radiogroup" aria-label="Accent color">{Object.entries(ACCENTS).map(([k, [c]]) => (
                <button key={k} type="button" role="radio" aria-checked={d.accent === k} aria-label={k} title={k} onClick={() => void set("accent")(k)} style={{ background: c }}
                  className={cn("h-7 w-7 rounded-full ring-offset-2 ring-offset-card transition-transform hover:scale-110", d.accent === k && "ring-2 ring-foreground")} />))}</div>
            </Row>
            <Row title="Card density" desc="Adjust the spacing of cards and content."><Choice icon={LayoutList} label="Card density" value={d.density} options={DENSITY} onChange={set("density")} /></Row>
          </CardContent></Card>
        </div>
      </div>

      <Card><CardContent className="space-y-4">
        <SectionHead icon={Bell} tint="blue" title="Notifications" description="Choose what you want to be notified about. Changes are saved automatically." action={
          <div className="flex gap-2"><Button variant="secondary" size="sm" onClick={reset}><RefreshCw />Reset to defaults</Button><Button size="sm" disabled={state === "saving"} onClick={() => void commit({ ...d })}>{state === "saving" ? "Saving…" : state === "saved" ? "Saved ✓" : "Save changes"}</Button></div>} />
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{NOTIFS.map(([k, t, sub]) => (
          <label key={k} className="flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition-colors hover:border-primary/40"><Checkbox className="mt-0.5" checked={d[k] as boolean} onCheckedChange={(v) => void set(k)((v === true) as Prefs[typeof k])} /><span><b className="block text-sm">{t}</b><small className="text-[13px] text-muted-foreground">{sub}</small></span></label>))}</div>
      </CardContent></Card>

      {user?.role === "admin" && <><ModelPanel /><ProcessingPanel /></>}
    </Page>
  );
}
