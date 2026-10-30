"use client";
import { ChevronDown, FileText, Paperclip, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { DocMeta } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Single-document picker. `value` is "" when nothing is chosen. */
export function DocSelect({ docs, value, onChange, placeholder, className, disabledIds = [] }: {
  docs: DocMeta[]; value: string; onChange: (id: string) => void; placeholder?: string; className?: string; disabledIds?: string[];
}) {
  return (
    <Select value={value || undefined} onValueChange={onChange} disabled={!docs.length}>
      <SelectTrigger className={cn("h-11", className)} aria-label={placeholder || "Select document"}>
        <span className="flex min-w-0 items-center gap-2"><FileText className="h-4 w-4 shrink-0 text-primary" /><SelectValue placeholder={docs.length ? placeholder || "Select a document from your library…" : "No documents yet — upload one to get started"} /></span>
      </SelectTrigger>
      <SelectContent>{docs.map((d) => <SelectItem key={d.id} value={d.id} disabled={disabledIds.includes(d.id)}>{d.name}</SelectItem>)}</SelectContent>
    </Select>
  );
}

/** Multi-document picker with checkboxes, select-all and removable chips. */
export function MultiDocSelect({ docs, value, onChange, placeholder = "Select document…", className }: {
  docs: DocMeta[]; value: string[]; onChange: (ids: string[]) => void; placeholder?: string; className?: string;
}) {
  const chosen = docs.filter((d) => value.includes(d.id));
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  const summary = chosen.length === 0 ? (docs.length ? placeholder : "No documents ready yet") : chosen.length === 1 ? chosen[0].name : `${chosen.length} documents selected`;
  return (
    <div className={cn("space-y-2", className)}>
      <Popover>
        <PopoverTrigger asChild>
          <button type="button" className={cn("flex h-11 w-full items-center gap-2.5 rounded-lg border border-input bg-card px-3 text-left text-sm shadow-sm transition-colors hover:border-primary/50", chosen.length ? "font-medium" : "text-muted-foreground")} aria-haspopup="listbox">
            <Paperclip className="h-4 w-4 shrink-0 text-primary" /><span className="flex-1 truncate">{summary}</span><ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] min-w-[280px] p-1.5">
          <div className="flex justify-between px-2 py-1.5">
            <Button variant="link" size="sm" className="h-auto text-xs" disabled={!docs.length || value.length === docs.length} onClick={() => onChange(docs.map((d) => d.id))}>Select all</Button>
            <Button variant="link" size="sm" className="h-auto text-xs" disabled={!value.length} onClick={() => onChange([])}>Clear</Button>
          </div>
          <div className="max-h-64 overflow-y-auto" role="listbox" aria-multiselectable>
            {docs.length === 0 && <p className="px-3 py-4 text-center text-sm text-muted-foreground">No ready documents</p>}
            {docs.map((d) => (
              <label key={d.id} role="option" aria-selected={value.includes(d.id)} className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium hover:bg-accent">
                <Checkbox checked={value.includes(d.id)} onCheckedChange={() => toggle(d.id)} /><span className="truncate" title={d.name}>{d.name}</span>
              </label>
            ))}
          </div>
        </PopoverContent>
      </Popover>
      {chosen.length > 1 && (
        <div className="flex flex-wrap gap-1.5">
          {chosen.map((d) => (
            <span key={d.id} className="inline-flex max-w-[220px] items-center gap-1 rounded-full bg-primary-soft py-1 pl-3 pr-1.5 text-xs font-semibold text-primary">
              <span className="truncate">{d.name}</span>
              <button type="button" aria-label={`Remove ${d.name}`} onClick={() => toggle(d.id)} className="rounded-full p-0.5 hover:bg-primary/20"><X className="h-3 w-3" /></button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
