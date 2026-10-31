"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { FileText, MessageSquareText, Search } from "lucide-react";
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { pageItem } from "@/lib/evidence";
import { useWorkspace } from "@/providers/workspace-provider";
import { NAV, UTILITY } from "./nav";

export function useCommandMenu() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setOpen((o) => !o); } };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);
  return [open, setOpen] as const;
}

/** Ctrl/⌘+K: jump to a page, open a document, search the library or ask a question. */
export function CommandMenu({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const router = useRouter();
  const { ready, openEvidence, askQuestion, prefs } = useWorkspace();
  const [q, setQ] = useState("");
  useEffect(() => { if (!open) setQ(""); }, [open]);
  const run = (fn: () => void) => { onOpenChange(false); fn(); };
  const text = q.trim();
  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <CommandInput value={q} onValueChange={setQ} placeholder="Search documents, jump to a page, or ask a question…" />
      <CommandList>
        <CommandEmpty>No results. Press Enter to ask the question instead.</CommandEmpty>
        {text && (
          <CommandGroup heading="Actions">
            <CommandItem value={`ask ${text}`} onSelect={() => run(() => askQuestion(text))}><MessageSquareText />Ask: “{text}”</CommandItem>
            <CommandItem value={`search ${text}`} onSelect={() => run(() => router.push(`/search?q=${encodeURIComponent(text)}`))}><Search />Search library for “{text}”</CommandItem>
          </CommandGroup>
        )}
        <CommandGroup heading="Go to">
          {[...NAV.filter((n) => n.href !== "/visuals" || prefs.visual_ai), UTILITY.settings, UTILITY.account].map(({ href, label, icon: Icon }) => (
            <CommandItem key={href} value={`go ${label}`} onSelect={() => run(() => router.push(href))}><Icon />{label}</CommandItem>
          ))}
        </CommandGroup>
        {ready.length > 0 && (
          <CommandGroup heading="Documents">
            {ready.slice(0, 40).map((d) => (
              <CommandItem key={d.id} value={`doc ${d.name}`} onSelect={() => run(() => openEvidence([pageItem(d.id, d.name, 1)]))}><FileText />{d.name}</CommandItem>
            ))}
          </CommandGroup>
        )}
      </CommandList>
    </CommandDialog>
  );
}
