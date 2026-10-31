"use client";
import { useRouter } from "next/navigation";
import { Braces, Eye, MessageSquareText, MoreHorizontal, ShieldCheck, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Hint } from "@/components/ui/tooltip";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useConfirm } from "@/components/shared/confirm";
import { pageItem } from "@/lib/evidence";
import type { DocRow } from "@/lib/types";
import { useWorkspace } from "@/providers/workspace-provider";
import { toast } from "sonner";

/** View / ask / overflow menu for one document; also used on the dashboard. */
export function DocActions({ d }: { d: DocRow }) {
  const router = useRouter();
  const confirm = useConfirm();
  const { openEvidence, setSel, remove } = useWorkspace();
  if (d.status === "uploading") return null;
  const go = (path: string) => { setSel([d.id]); router.push(path); }; // "use just this document" for the tool being opened
  const del = async () => {
    if (!(await confirm({ title: `Delete “${d.name}”?`, description: "The document, its index and every analysis are removed. This cannot be undone.", confirmLabel: "Delete", destructive: true }))) return;
    try { await remove(d.id); toast.success("Document deleted"); } catch (e) { toast.error(e instanceof Error ? e.message : "Could not delete"); }
  };
  const ready = d.status === "ready";
  return (
    <div className="flex items-center justify-end gap-0.5">
      {ready && <Hint label="View document"><Button variant="ghost" size="icon" aria-label="View document" onClick={() => openEvidence([pageItem(d.id, d.name, 1)])}><Eye /></Button></Hint>}
      {ready && <Hint label="Ask about this document"><Button variant="ghost" size="icon" aria-label="Ask about this document" onClick={() => go("/ask")}><MessageSquareText /></Button></Hint>}
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label="More actions"><MoreHorizontal /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {ready && <DropdownMenuItem onSelect={() => go("/insights")}><Sparkles />Open insights</DropdownMenuItem>}
          {ready && <DropdownMenuItem onSelect={() => go("/extract")}><Braces />Extract data</DropdownMenuItem>}
          {ready && <DropdownMenuItem onSelect={() => go("/privacy")}><ShieldCheck />Privacy scan</DropdownMenuItem>}
          {ready && <DropdownMenuSeparator />}
          <DropdownMenuItem destructive onSelect={() => void del()}><Trash2 />Delete</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
