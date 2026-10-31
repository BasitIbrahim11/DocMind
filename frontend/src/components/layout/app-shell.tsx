"use client";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { AlertTriangle } from "lucide-react";
import { ConfirmProvider } from "@/components/shared/confirm";
import { ModelBanner } from "@/components/shared/model-status";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/providers/workspace-provider";
import { CommandMenu, useCommandMenu } from "./command-menu";
import { Sidebar } from "./sidebar";
import { Topbar } from "./topbar";
import { EvidenceViewer } from "@/components/evidence/evidence-viewer";

export function AppShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const { offline, evidence, closeEvidence } = useWorkspace();
  const [menu, setMenu] = useState(false);
  const [cmd, setCmd] = useCommandMenu();
  useEffect(() => setMenu(false), [path]);
  const wide = path.startsWith("/ask") || path.startsWith("/visuals");
  return (
    <TooltipProvider>
      <ConfirmProvider>
        <div className="flex h-screen overflow-hidden">
          <aside className="hidden w-[250px] shrink-0 md:block"><Sidebar /></aside>
          {menu && (
            <div className="fixed inset-0 z-40 md:hidden">
              <div className="absolute inset-0 bg-black/50" onClick={() => setMenu(false)} />
              <div className="absolute inset-y-0 left-0 w-[270px] animate-in slide-in-from-left"><Sidebar onNavigate={() => setMenu(false)} /></div>
            </div>
          )}
          <div className="flex min-w-0 flex-1 flex-col">
            <Topbar onMenu={() => setMenu(true)} onSearch={() => setCmd(true)} />
            <ModelBanner />
            {offline && (
              <div role="alert" className="flex items-center gap-2 border-b border-warning/30 bg-warning-soft px-7 py-2.5 text-sm font-medium text-warning">
                <AlertTriangle className="h-4 w-4" />Cannot reach the DocMind backend. Start it with <code className="rounded bg-card/60 px-1.5">python run.py</code> — retrying automatically.
              </div>
            )}
            <main className={cn("flex-1 overflow-y-auto", wide ? "p-0" : "px-4 pb-12 pt-5 md:px-7 md:pt-6")}>
              <div key={path} className={cn("animate-fade-up", wide && "h-full")}>{children}</div>
            </main>
          </div>
          {evidence && <EvidenceViewer items={evidence.items} index={evidence.index} onClose={closeEvidence} />}
        </div>
        <CommandMenu open={cmd} onOpenChange={setCmd} />
        <Toaster />
      </ConfirmProvider>
    </TooltipProvider>
  );
}
