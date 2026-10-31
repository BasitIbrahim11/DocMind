"use client";
import { useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, FolderOpen, Grid3x3, List, Plus, Search, SlidersHorizontal, Trash2, UploadCloud } from "lucide-react";
import { toast } from "sonner";
import { useConfirm } from "@/components/shared/confirm";
import { EmptyState } from "@/components/shared/empty-state";
import { FileIcon } from "@/components/shared/file-icon";
import { IconTile } from "@/components/shared/section";
import { StatusCell } from "@/components/shared/status-cell";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ACCEPT } from "@/lib/api";
import { ago, fmtDate, fmtDateTime, fmtSize, fmtTime, kindOf, type FileKind } from "@/lib/format";
import type { DocRow } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/providers/workspace-provider";
import { DocActions } from "./doc-actions";

/** When a row was added. A file still being uploaded has no server date yet: it is the newest thing in the library. */
const added = (d: DocRow) => (d.created ? Date.parse(d.created) || 0 : Number.MAX_SAFE_INTEGER);
const SORTS: Record<string, [string, (a: DocRow, b: DocRow) => number]> = {
  newest: ["Date added (newest)", (a, b) => added(b) - added(a)],
  oldest: ["Date added (oldest)", (a, b) => added(a) - added(b)],
  name: ["Name (A–Z)", (a, b) => a.name.localeCompare(b.name)],
  nameDesc: ["Name (Z–A)", (a, b) => b.name.localeCompare(a.name)],
  pages: ["Pages (most first)", (a, b) => (b.num_pages || 0) - (a.num_pages || 0)],
  pagesAsc: ["Pages (fewest first)", (a, b) => (a.num_pages || 0) - (b.num_pages || 0)],
  size: ["Size (largest first)", (a, b) => (b.size || 0) - (a.size || 0)],
};
/** A column header sorts by its first order, then flips to its second; the arrow shows the direction in use. */
const COLUMN_SORT = { document: ["name", "nameDesc"], date: ["newest", "oldest"], pages: ["pages", "pagesAsc"] } as const;
const DIRECTION: Record<string, "ascending" | "descending"> = { newest: "descending", oldest: "ascending", name: "ascending", nameDesc: "descending", pages: "descending", pagesAsc: "ascending" };
const ADDED = [["any", "Any time", 0], ["today", "Today", 1], ["week", "Last 7 days", 7], ["month", "Last 30 days", 30]] as const;
/** Documents added within the last `days` calendar days (today = since local midnight). Uploads in progress always count. */
const within = (d: DocRow, days: number) => {
  if (!days || !d.created) return true;
  const from = new Date(); from.setHours(0, 0, 0, 0); from.setDate(from.getDate() - (days - 1));
  return Date.parse(d.created) >= from.getTime();
};
const STATUSES = [["all", "All statuses"], ["ready", "Ready"], ["processing", "Processing"], ["error", "Failed"]] as const;
const TYPES: [FileKind | "all", string, string | null][] = [["all", "All documents", null], ["PDF", "PDF", "bg-red-500"], ["Image", "Images", "bg-blue-500"], ["TIFF", "TIFF", "bg-violet-500"], ["Other", "Others", "bg-slate-400"]];
const TYPE_BADGE: Record<FileKind, string> = { PDF: "bg-red-500/10 text-red-500", Image: "bg-blue-500/10 text-blue-500", TIFF: "bg-violet-500/10 text-violet-500", Other: "bg-slate-500/10 text-slate-500" };

function Thumb({ d }: { d: DocRow }) {
  const [bad, setBad] = useState(false);
  const { prefs } = useWorkspace();
  if (d.status !== "ready" || bad || !prefs.previews) return <FileIcon name={d.name} />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img loading="lazy" alt="" src={`/api/documents/${d.id}/pages/1/image`} onError={() => setBad(true)} className="h-10 w-8 shrink-0 rounded-md border bg-white object-cover object-top" />;
}

export function DocumentLibrary({ full = false }: { full?: boolean }) {
  const { docs, pending, sel, toggle, setSel, removeMany, upload, prefs, setPrefs, status } = useWorkspace();
  const confirm = useConfirm();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [q, setQ] = useState("");
  const [type, setType] = useState<FileKind | "all">("all");
  const [state, setState] = useState<string>("all");
  const [period, setPeriod] = useState<(typeof ADDED)[number][0]>("any");
  const [sort, setSort] = useState("newest");
  const [deleting, setDeleting] = useState(false);
  const view = prefs.doc_view;

  const all = useMemo<DocRow[]>(() => [
    ...pending.map((p) => ({ id: p.tmp, name: p.name, status: "uploading" as const, pct: p.pct, loaded: p.loaded, speed: p.speed, size: p.size, error: p.error ?? null, num_pages: 0, stage: "", progress: 0, created: "", enriching: false })),
    ...docs,
  ], [docs, pending]);
  const counts = useMemo(() => all.reduce<Record<string, number>>((c, d) => ({ ...c, [kindOf(d.name)]: (c[kindOf(d.name)] || 0) + 1 }), { all: all.length }), [all]);
  const rows = useMemo(() => all.filter((d) => (type === "all" || kindOf(d.name) === type)
    && (state === "all" || d.status === state || (state === "processing" && d.status === "uploading"))
    && within(d, ADDED.find(([k]) => k === period)![2])
    && d.name.toLowerCase().includes(q.trim().toLowerCase())).sort(SORTS[sort][1]), [all, type, state, period, q, sort]);
  const shown = full ? rows : rows.slice(0, 6);
  const ready = rows.filter((d) => d.status === "ready");
  const allOn = ready.length > 0 && ready.every((d) => sel.includes(d.id));
  const chosen = docs.filter((d) => sel.includes(d.id));
  const pick = (files: FileList | File[]) => void upload([...files]);

  const deleteChosen = async () => {
    const n = chosen.length;
    if (!(await confirm({ title: `Delete ${n} selected document${n === 1 ? "" : "s"}?`, description: "This cannot be undone.", confirmLabel: "Delete", destructive: true }))) return;
    setDeleting(true);
    const failed = await removeMany(chosen.map((d) => d.id));
    setDeleting(false);
    if (failed) toast.error(`${failed} document${failed === 1 ? "" : "s"} could not be deleted.`);
    else toast.success(`Deleted ${n} document${n === 1 ? "" : "s"}`);
  };
  const toggleAll = () => setSel((s) => (allOn ? s.filter((id) => !ready.some((d) => d.id === id)) : [...new Set([...s, ...ready.map((d) => d.id)])]));
  const head = (col: keyof typeof COLUMN_SORT, label: string, className?: string) => {
    const [first, second] = COLUMN_SORT[col], on = sort === first || sort === second;
    const Arrow = !on ? ArrowUpDown : DIRECTION[sort] === "ascending" ? ArrowUp : ArrowDown;
    return (
      <th className={cn("p-2", className)} aria-sort={on ? DIRECTION[sort] : "none"}>
        <button onClick={() => setSort(sort === first ? second : first)} className={cn("inline-flex items-center gap-1 rounded uppercase tracking-wide transition-colors hover:text-foreground", on && "text-foreground")}>
          {label}<Arrow className={cn("h-3.5 w-3.5", !on && "opacity-40")} />
        </button>
      </th>
    );
  };
  const note = (d: DocRow) => (d.status === "error" ? <span className="text-destructive">{d.error}</span> : d.status === "uploading" ? "Uploading…" : "Added " + ago(d.created));

  return (
    <section className="surface card-pad space-y-4">
      <header className="flex flex-wrap items-center gap-3">
        {/* the Documents page already has its own header card; the dashboard embeds the library with this title */}
        {!full && <IconTile icon={FolderOpen} className="h-11 w-11" />}
        {!full && <div className="min-w-0 flex-1"><h2 className="text-lg font-extrabold tracking-tight">Document library</h2><p className="text-[13px] text-muted-foreground">Upload, manage and analyse your documents. Supported: PDF, PNG, JPG, TIFF (scanned pages).</p></div>}
        <div className={cn("flex flex-wrap items-center gap-2", full && "w-full justify-end")}>
          {full && (
            <>
              <div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search documents…" aria-label="Search in documents" className="h-9 w-44 pl-9 sm:w-56" /></div>
              <DropdownMenu>
                <DropdownMenuTrigger asChild><Button variant={state === "all" && period === "any" ? "secondary" : "soft"} size="sm"><SlidersHorizontal />Filter</Button></DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuLabel>Status</DropdownMenuLabel>
                  <DropdownMenuRadioGroup value={state} onValueChange={setState}>{STATUSES.map(([k, l]) => <DropdownMenuRadioItem key={k} value={k}>{l}</DropdownMenuRadioItem>)}</DropdownMenuRadioGroup>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel>Date added</DropdownMenuLabel>
                  <DropdownMenuRadioGroup value={period} onValueChange={(v) => setPeriod(v as typeof period)}>{ADDED.map(([k, l]) => <DropdownMenuRadioItem key={k} value={k}>{l}</DropdownMenuRadioItem>)}</DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          )}
          <div className="flex rounded-lg border p-0.5" role="group" aria-label="Library view">
            {([["grid", Grid3x3, "Grid view"], ["list", List, "List view"]] as const).map(([k, Icon, label]) => (
              <button key={k} aria-label={label} aria-pressed={view === k} onClick={() => setPrefs({ doc_view: k })} className={cn("grid h-8 w-8 place-items-center rounded-md transition-colors", view === k ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent")}><Icon className="h-4 w-4" /></button>
            ))}
          </div>
          <Button onClick={() => input.current?.click()}><Plus />Upload</Button>
        </div>
      </header>
      <input ref={input} type="file" hidden multiple accept={ACCEPT} onChange={(e) => { if (e.target.files) pick(e.target.files); e.target.value = ""; }} />

      <div role="button" tabIndex={0} onClick={() => input.current?.click()} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files); }}
        className={cn("flex cursor-pointer flex-col items-center gap-1 rounded-xl border-2 border-dashed px-4 py-5 text-center transition-colors", over ? "border-primary bg-primary-soft" : "border-input hover:border-primary/60 hover:bg-primary-soft/50")}>
        <p className="flex items-center gap-2 text-sm"><UploadCloud className="h-5 w-5 text-primary" /><b>Drop files here</b> or <u className="text-primary">click to browse</u></p>
        <small className="text-xs text-muted-foreground">PDF, PNG, JPG, TIFF — scanned pages supported{status?.max_upload_mb ? ` (max ${status.max_upload_mb} MB per file)` : ""}</small>
      </div>

      {full && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter by type">
            {TYPES.map(([k, label, dot]) => (
              <button key={k} role="tab" aria-selected={type === k} onClick={() => setType(k)}
                className={cn("flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-[13px] font-semibold transition-colors", type === k ? "border-primary bg-primary-soft text-primary" : "text-muted-foreground hover:border-primary/40")}>
                {dot && <i className={cn("h-2 w-2 rounded-full", dot)} />}{label}<span className="rounded-full bg-muted px-1.5 text-[11px]">{counts[k] || 0}</span>
              </button>
            ))}
          </div>
          <Select value={sort} onValueChange={setSort}>
            <SelectTrigger className="h-9 w-52 text-[13px]" aria-label="Sort by"><SelectValue /></SelectTrigger>
            <SelectContent>{Object.entries(SORTS).map(([k, [l]]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      )}

      {chosen.length > 0 && full && (
        <div role="region" aria-label="Bulk actions" className="flex flex-wrap items-center gap-3 rounded-xl bg-primary-soft px-4 py-2.5 text-sm">
          <b>{chosen.length} selected</b>
          <Button variant="secondary" size="sm" onClick={() => setSel([])}>Clear selection</Button>
          <Button variant="outlineDestructive" size="sm" disabled={deleting} onClick={deleteChosen}><Trash2 />{deleting ? "Deleting…" : `Delete selected (${chosen.length})`}</Button>
        </div>
      )}

      {shown.length === 0 ? (
        <EmptyState icon={all.length ? Search : UploadCloud} title={all.length ? "No documents match" : "No documents yet"}
          text={all.length ? "Try a different search or filter." : "Upload once — every tool (Ask, Visual, Extract, Compare, Privacy) uses your library."}>
          {!all.length && <Button size="lg" onClick={() => input.current?.click()}><Plus />Upload document</Button>}
          {(q || type !== "all" || state !== "all" || period !== "any") && <Button variant="secondary" onClick={() => { setQ(""); setType("all"); setState("all"); setPeriod("any"); }}>Clear filters</Button>}
        </EmptyState>
      ) : view === "list" ? (
        <div className="-mx-1 overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead><tr className="text-left text-xs font-bold uppercase tracking-wide text-muted-foreground">
              <th className="w-10 p-2"><Checkbox aria-label="Use all listed documents" checked={allOn ? true : ready.some((d) => sel.includes(d.id)) ? "indeterminate" : false} disabled={!ready.length} onCheckedChange={toggleAll} /></th>
              {head("document", "Document")}<th className="p-2">Type</th>{head("date", "Date added")}{head("pages", "Pages", "text-right [&>button]:flex-row-reverse")}{full && <><th className="p-2 text-right">Tables</th><th className="p-2 text-right">Figures</th></>}<th className="p-2">Status</th><th className="p-2 text-right">Actions</th>
            </tr></thead>
            <tbody className="divide-y">
              {shown.map((d) => {
                const k = kindOf(d.name), st = "stats" in d ? d.stats : undefined;
                return (
                  <tr key={d.id} className={cn("transition-colors hover:bg-accent/50", sel.includes(d.id) && "bg-primary-soft/60")}>
                    <td className="p-2"><Checkbox aria-label={`Use ${d.name}`} checked={sel.includes(d.id)} disabled={d.status !== "ready"} onCheckedChange={() => toggle(d.id)} /></td>
                    <td className="p-2"><div className="flex min-w-0 items-center gap-3"><Thumb d={d} /><div className="min-w-0"><b className="block max-w-[320px] truncate" title={d.name}>{d.name}</b><small className="text-xs text-muted-foreground">{d.status === "error" ? note(d) : fmtSize(d.size) || (d.status === "uploading" ? "Uploading…" : "")}</small></div></div></td>
                    <td className="p-2"><span className={cn("rounded-full px-2.5 py-0.5 text-xs font-bold", TYPE_BADGE[k])}>{k === "Other" ? "File" : k}</span></td>
                    <td className="whitespace-nowrap p-2">{d.created ? <time dateTime={d.created} title={`${fmtDateTime(d.created)} · ${ago(d.created)}`}><b className="block font-semibold">{fmtDate(d.created)}</b><small className="text-xs text-muted-foreground">{fmtTime(d.created)}</small></time> : <span className="text-muted-foreground">Uploading…</span>}</td>
                    <td className="p-2 text-right tabular-nums">{d.num_pages || "–"}</td>
                    {full && <><td className="p-2 text-right tabular-nums">{st?.tables ?? "–"}</td><td className="p-2 text-right tabular-nums">{st?.figures ?? "–"}</td></>}
                    <td className="p-2"><StatusCell d={d} /></td>
                    <td className="p-2"><DocActions d={d} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((d) => (
            <div key={d.id} className={cn("group relative flex flex-col gap-2 rounded-xl border bg-card p-4 transition-all hover:-translate-y-0.5 hover:shadow-card", sel.includes(d.id) && "border-primary bg-primary-soft/40")}>
              <label className="absolute right-3 top-3"><Checkbox aria-label={`Use ${d.name}`} checked={sel.includes(d.id)} disabled={d.status !== "ready"} onCheckedChange={() => toggle(d.id)} /></label>
              <Thumb d={d} />
              <b className="truncate pr-6 text-sm" title={d.name}>{d.name}</b>
              <small className="text-xs text-muted-foreground" title={d.created ? fmtDateTime(d.created) : undefined}>{d.num_pages ? `${d.num_pages} page${d.num_pages === 1 ? "" : "s"} · ` : ""}{fmtSize(d.size)}{d.size ? " · " : ""}{note(d)}</small>
              <div className="mt-auto flex items-center justify-between pt-1"><StatusCell d={d} /><DocActions d={d} /></div>
            </div>
          ))}
        </div>
      )}
      {full ? <p className="text-center text-xs text-muted-foreground">{rows.length} of {all.length} document{all.length === 1 ? "" : "s"} · {sel.length} in use across all tools</p>
        : rows.length > shown.length && <p className="text-center text-sm"><a href="/documents" className="font-semibold text-primary hover:underline">View all {rows.length} documents →</a></p>}
    </section>
  );
}
