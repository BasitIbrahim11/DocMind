"use client";
import Link from "next/link";
import { ArrowRight, Database, FileText, HardDrive } from "lucide-react";
import { SectionCard } from "@/components/shared/page";
import { StatCard } from "@/components/shared/section";
import { Button } from "@/components/ui/button";
import { fmtBytes, fmtSize } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/providers/workspace-provider";

/** Settings → Storage: what the signed-in user's documents and their search indexes take, against the account quota. */
export function StoragePanel() {
  const { dash, docs } = useWorkspace();
  const s = dash?.storage;
  const pct = s?.quota ? Math.min(100, (s.used / s.quota) * 100) : 0;
  const biggest = docs.filter((d) => d.size > 0).sort((a, b) => b.size - a.size).slice(0, 6);
  const top = biggest[0]?.size || 1;
  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard icon={HardDrive} tint="blue" label="Used" value={s ? fmtBytes(s.used) : "–"} hint="Documents, page images and indexes" />
        <StatCard icon={Database} tint="green" label="Available" value={s ? (s.quota ? fmtBytes(Math.max(0, s.quota - s.used)) : "Unlimited") : "–"} hint={s?.quota ? `of ${fmtBytes(s.quota)} quota` : "No quota is set on this server"} />
        <StatCard icon={FileText} tint="purple" label="Documents" value={docs.length} hint={dash ? `${dash.total.pages} pages indexed` : undefined} />
      </div>
      <SectionCard icon={HardDrive} tint="blue" title="Storage usage" description="Your account's share of this server's disk."
        action={<Button asChild variant="secondary" size="sm"><Link href="/documents">Manage documents<ArrowRight /></Link></Button>}>
        {!s ? <p className="text-sm text-muted-foreground">Reading your usage…</p> : (
          <div className="space-y-2">
            <div className="flex items-baseline justify-between text-sm"><b>{fmtBytes(s.used)}{s.quota ? ` of ${fmtBytes(s.quota)}` : ""}</b>{s.quota > 0 && <span className="font-semibold tabular-nums text-muted-foreground">{Math.round(pct)}%</span>}</div>
            {s.quota > 0 && <div className="h-3 overflow-hidden rounded-full bg-secondary" role="meter" aria-label="Storage used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}><i className={cn("block h-full rounded-full transition-all duration-500", pct >= 90 ? "bg-destructive" : pct >= 75 ? "bg-warning" : "bg-primary")} style={{ width: `${Math.max(pct, 1.5)}%` }} /></div>}
            <small className="block text-xs text-muted-foreground">Deleting a document frees its file, page images and search index.</small>
          </div>
        )}
      </SectionCard>
      <SectionCard icon={FileText} tint="purple" title="Largest documents" description="Original file sizes — the quickest way to free space.">
        {biggest.length === 0 ? <p className="text-sm text-muted-foreground">No documents yet.</p> : (
          <ul className="divide-y">{biggest.map((d) => (
            <li key={d.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 py-2.5 text-sm md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto]">
              <span className="truncate font-semibold" title={d.name}>{d.name}</span>
              <span className="order-last col-span-2 h-1.5 overflow-hidden rounded-full bg-secondary md:order-none md:col-span-1"><i className="block h-full rounded-full bg-primary/70" style={{ width: `${Math.max(2, (d.size / top) * 100)}%` }} /></span>
              <span className="tabular-nums text-muted-foreground">{fmtSize(d.size)}</span>
            </li>))}</ul>
        )}
      </SectionCard>
    </div>
  );
}
