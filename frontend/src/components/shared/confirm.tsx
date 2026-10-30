"use client";
import { createContext, useCallback, useContext, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface Opts { title: string; description?: string; confirmLabel?: string; destructive?: boolean }
const Ctx = createContext<((o: Opts) => Promise<boolean>) | null>(null);
export const useConfirm = () => {
  const c = useContext(Ctx);
  if (!c) throw new Error("useConfirm must be used inside <ConfirmProvider>");
  return c;
};

/** Promise-based confirmation dialog: `if (await confirm({ title: "Delete?" })) …` */
export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [opts, setOpts] = useState<Opts | null>(null);
  const resolver = useRef<(v: boolean) => void>();
  const confirm = useCallback((o: Opts) => new Promise<boolean>((res) => { resolver.current = res; setOpts(o); }), []);
  const close = (v: boolean) => { resolver.current?.(v); setOpts(null); };
  return (
    <Ctx.Provider value={confirm}>
      {children}
      <Dialog open={!!opts} onOpenChange={(o) => !o && close(false)}>
        <DialogContent hideClose>
          <DialogHeader><DialogTitle>{opts?.title}</DialogTitle>{opts?.description && <DialogDescription>{opts.description}</DialogDescription>}</DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => close(false)}>Cancel</Button>
            <Button variant={opts?.destructive ? "destructive" : "default"} onClick={() => close(true)}>{opts?.confirmLabel || "Confirm"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Ctx.Provider>
  );
}
