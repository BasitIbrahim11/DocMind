"use client";
import { useState } from "react";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, LayoutDashboard, BadgeCheck, CalendarClock, BarChart3, Braces, FileText, Image as ImageIcon, MessageSquareText, ShieldCheck, Sparkles, Table2, ArrowLeftRight, Search, AlertCircle, Scale } from "lucide-react";
import { DocumentLibrary } from "@/components/documents/library";
import { Donut, MiniBars, PageBars, Spark } from "@/components/shared/charts";
import { Button } from "@/components/ui/button";
import { ago } from "@/lib/format";
import { visibleEvent } from "@/lib/prefs";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/providers/workspace-provider";
import { Page } from "@/components/shared/page";

const EVENT: Record<string, [typeof FileText, string]> = {
  security: [ShieldCheck, "text-red-500 bg-red-500/12"], indexed: [FileText, "text-emerald-500 bg-emerald-500/12"], summary: [Sparkles, "text-violet-500 bg-violet-500/12"],
  tables: [Table2, "text-blue-500 bg-blue-500/12"], figures: [ImageIcon, "text-orange-500 bg-orange-500/12"], ask: [MessageSquareText, "text-blue-500 bg-blue-500/12"],
  extract: [Braces, "text-emerald-500 bg-emerald-500/12"], compare: [ArrowLeftRight, "text-orange-500 bg-orange-500/12"], privacy: [ShieldCheck, "text-violet-500 bg-violet-500/12"], verify: [BadgeCheck, "text-emerald-500 bg-emerald-500/12"], timeline: [CalendarClock, "text-blue-500 bg-blue-500/12"], error: [AlertCircle, "text-red-500 bg-red-500/12"],
};
const TYPE_COLOR: Record<string, string> = { PDF: "#ef4444", Images: "#3b82f6", TIFF: "#8b5cf6", Others: "#94a3b8" };
const n = (v: unknown) => Number(v) || 0; // tolerate a missing field instead of showing NaN

function Kpi({ icon: Icon, color, label, value, week, art }: { icon: typeof FileText; color: string; label: string; value: number; week: number; art: React.ReactNode }) {
  return (
    <div className="surface flex items-center gap-4 card-pad">
      <i className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl text-white shadow-sm" style={{ background: color }}><Icon className="h-6 w-6" /></i>
      <div className="min-w-0 flex-1">
        <span className="block truncate text-[13px] text-muted-foreground">{label}</span><b className="block text-[28px] font-extrabold leading-tight tracking-tight tabular-nums">{value}</b>
        <em className={cn("flex items-center gap-1 text-xs font-semibold not-italic", week ? "text-success" : "text-muted-foreground")}>{week ? <><ArrowUpRight className="h-3.5 w-3.5" />+{week} this week</> : "No change this week"}</em>
      </div>
      <div className="hidden shrink-0 2xl:block">{art}</div>
    </div>
  );
}

function Legend({ rows }: { rows: [string, number, string][] }) {
  const total = rows.reduce((a, r) => a + r[1], 0);
  return (
    <ul className="min-w-[150px] flex-1 space-y-1.5 text-[13px]">
      {rows.map(([k, v, c]) => <li key={k} className="flex items-center gap-2 whitespace-nowrap"><i className="h-2.5 w-2.5 rounded-sm" style={{ background: c }} />{k}<span className="ml-auto tabular-nums text-muted-foreground">{v} ({total ? Math.round((v / total) * 100) : 0}%)</span></li>)}
    </ul>
  );
}

export function Dashboard() {
  const { docs, dash, prefs } = useWorkspace();
  const [allEvents, setAllEvents] = useState(false);
  const t = dash?.total ?? { documents: docs.length, pages: 0, tables: 0, figures: 0 };
  const w = dash?.week ?? { documents: 0, pages: 0, tables: 0, figures: 0 };
  const s = dash?.series ?? { documents: [], pages: Array(14).fill(0), tables: Array(14).fill(0), figures: Array(14).fill(0) };
  const types = dash?.types ?? { PDF: 0, Images: 0, TIFF: 0, Others: 0 };
  const typeTotal = Object.values(types).reduce((a, b) => a + b, 0);
  const content = { pages: n(dash?.content?.pages), tables: n(dash?.content?.tables), figures: n(dash?.content?.figures) };
  const cTotal = content.pages + content.tables + content.figures;
  const shown = (dash?.events ?? []).filter((e) => visibleEvent(e, prefs));
  const events = shown.slice(0, allEvents ? 15 : 5);
  const quick = [
    { href: "/insights", icon: Sparkles, title: "Document insights", text: "Summary, findings, risks, metrics", c: "#7c5cf0" },
    { href: "/ask", icon: MessageSquareText, title: "Ask & reason", text: "Answers from your documents", c: "#3b82f6" },
    { href: "/search", icon: Search, title: "Library search", text: "Find any passage instantly", c: "#14b8a6" },
    { href: "/visuals", icon: BarChart3, title: "Visual intelligence", text: "Understand charts and figures", c: "#22a06b" },
    { href: "/compare", icon: Scale, title: "Compare documents", text: "Differences and comparison Q&A", c: "#f0752e" },
    { href: "/privacy", icon: ShieldCheck, title: "Privacy scan", text: "Find and redact personal data", c: "#ec4899" },
  ].filter((q) => q.href !== "/visuals" || prefs.visual_ai);

  return (
    <Page icon={LayoutDashboard} title="Dashboard" description="Your intelligent document workspace — activity, library and shortcuts.">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi icon={FileText} color="#2f7bf5" label="Total documents" value={t.documents} week={w.documents} art={<FileText className="h-11 w-11 text-info/30" strokeWidth={1.2} />} />
        <Kpi icon={FileText} color="#8b5cf6" label="Pages indexed" value={t.pages} week={w.pages} art={<Spark data={s.pages} color="#8b5cf6" />} />
        <Kpi icon={Table2} color="#22a06b" label="Tables found" value={t.tables} week={w.tables} art={<MiniBars data={s.tables} color="#22a06b" />} />
        <Kpi icon={ImageIcon} color="#f0752e" label="Charts & figures" value={t.figures} week={w.figures} art={<Spark data={s.figures} color="#f0752e" />} />
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-5">
          <DocumentLibrary />
          <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
            <section className="surface card-pad"><h3 className="mb-3 text-sm font-bold">Document types</h3>
              <div className="flex flex-wrap items-center gap-4"><Donut parts={Object.entries(types).map(([label, value]) => ({ label, value, color: TYPE_COLOR[label] }))} center={typeTotal} caption="Documents" size={112} /><Legend rows={Object.entries(types).map(([k, v]) => [k, v, TYPE_COLOR[k]])} /></div></section>
            <section className="surface card-pad md:col-span-2 2xl:col-span-1"><h3 className="mb-3 text-sm font-bold">Page distribution</h3>
              <PageBars buckets={dash?.page_buckets ?? ["1-5", "6-10", "11-15", "16-20", "21-25"].map((label) => ({ label, count: 0 }))} /></section>
            <section className="surface card-pad"><h3 className="mb-3 text-sm font-bold">Content analysis</h3>
              <div className="flex flex-wrap items-center gap-4"><Donut parts={[{ label: "Pages", value: content.pages, color: "#3b82f6" }, { label: "Tables", value: content.tables, color: "#22a06b" }, { label: "Figures", value: content.figures, color: "#f0752e" }]} center={cTotal} caption="Total items" size={112} />
                <Legend rows={[["Pages", content.pages, "#3b82f6"], ["Tables", content.tables, "#22a06b"], ["Figures", content.figures, "#f0752e"]]} /></div></section>
          </div>
        </div>

        <div className="space-y-5">
          {prefs.show_activity && (
            <section className="surface card-pad">
              <header className="mb-3 flex items-center justify-between"><h2 className="text-base font-extrabold">Recent activity</h2>
                {shown.length > 5 && <Button variant="link" size="sm" onClick={() => setAllEvents(!allEvents)}>{allEvents ? "Show less" : "View all"}<ArrowRight /></Button>}</header>
              {events.length === 0 ? <p className="py-4 text-sm text-muted-foreground">Nothing yet — uploads and questions will appear here.</p> : (
                <ul className="space-y-3.5">
                  {events.map((e) => {
                    const [Icon, tint] = EVENT[e.kind] || EVENT.indexed;
                    return (
                      <li key={e.id} className="flex items-start gap-3">
                        <i className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-full", tint)}><Icon className="h-4 w-4" /></i>
                        <div className="min-w-0 flex-1"><b className="block truncate text-[13px]">{e.title}</b><small className="block truncate text-xs text-muted-foreground">{e.detail}</small></div>
                        <time className="shrink-0 text-xs text-muted-foreground">{ago(e.ts)}</time>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}
          <section className="surface card-pad">
            <h2 className="mb-3 text-base font-extrabold">Quick actions</h2>
            <div className="grid grid-cols-2 gap-2.5">
              {quick.map(({ href, icon: Icon, title, text, c }) => (
                <Link key={href} href={href} style={{ "--qc": c } as React.CSSProperties} className="group relative flex flex-col gap-1 rounded-xl border bg-[color-mix(in_srgb,var(--qc)_7%,transparent)] p-3.5 transition-all hover:-translate-y-0.5 hover:border-[var(--qc)] hover:shadow-card">
                  <i className="mb-1 grid h-9 w-9 place-items-center rounded-lg bg-[color-mix(in_srgb,var(--qc)_16%,transparent)] text-[var(--qc)]"><Icon className="h-[18px] w-[18px]" /></i>
                  <ArrowUpRight className="absolute right-3 top-3 h-3.5 w-3.5 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                  <b className="text-[13px] leading-tight">{title}</b><small className="text-[11.5px] leading-snug text-muted-foreground">{text}</small>
                </Link>
              ))}
            </div>
          </section>
        </div>
      </div>
    </Page>
  );
}
