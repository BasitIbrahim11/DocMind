"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { api, del, put, uploadFile } from "@/lib/api";
import { applyAppearance, DEFAULT_PREFS } from "@/lib/prefs";
import type { Dashboard, DocMeta, PendingUpload, Prefs, Status } from "@/lib/types";
import { useSession } from "./session-provider";

export interface ViewTarget { doc_id: string; doc_name?: string; page: number; bbox?: number[] | null }

interface WorkspaceCtx {
  docs: DocMeta[];
  ready: DocMeta[];
  pending: PendingUpload[];
  sel: string[];
  selReady: string[];
  setSel: (ids: string[] | ((s: string[]) => string[])) => void;
  toggle: (id: string) => void;
  status: Status | null;
  dash: Dashboard | null;
  offline: boolean;
  busy: boolean;
  prefs: Prefs;
  setPrefs: (patch: Partial<Prefs>) => Promise<void>;
  refresh: () => Promise<void>;
  upload: (files: File[]) => Promise<void>;
  remove: (id: string) => Promise<void>;
  removeMany: (ids: string[]) => Promise<number>;
  viewer: ViewTarget | null;
  openViewer: (v: ViewTarget) => void;
  closeViewer: () => void;
  /** Sends a question to Ask & Reason (used by the command menu and Insights). */
  askQuestion: (q: string) => void;
}

const Ctx = createContext<WorkspaceCtx | null>(null);
export const useWorkspace = () => {
  const c = useContext(Ctx);
  if (!c) throw new Error("useWorkspace must be used inside <WorkspaceProvider>");
  return c;
};

const readSel = (key: string): string[] => {
  try { const v = JSON.parse(localStorage.getItem(key) || "[]"); return Array.isArray(v) ? v : []; } catch { return []; }
};

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const { user } = useSession();
  const router = useRouter();
  const LS = `docmind.selected.v2.${user!.id}`; // selections are per account
  const [docs, setDocs] = useState<DocMeta[]>([]);
  const [pending, setPending] = useState<PendingUpload[]>([]);
  const [sel, setSelState] = useState<string[]>([]);
  const [status, setStatus] = useState<Status | null>(null);
  const [dash, setDash] = useState<Dashboard | null>(null);
  const [offline, setOffline] = useState(false);
  const [prefs, setPrefsState] = useState<Prefs | null>(null);
  const [viewer, setViewer] = useState<ViewTarget | null>(null);
  const polling = useRef(false);

  // ---- preferences
  const setPrefs = useCallback(async (patch: Partial<Prefs>) => {
    setPrefsState((p) => ({ ...(p || DEFAULT_PREFS), ...patch })); // applied instantly, then saved
    try { setPrefsState(await put<Prefs>("/prefs", patch)); } catch { api<Prefs>("/prefs").then(setPrefsState).catch(() => {}); }
  }, []);
  useEffect(() => {
    api<Prefs>("/prefs").then((p) => {
      setPrefsState(p);
      if (p.remember_selection) setSelState(readSel(LS)); // "Remember last selected document"
      if (typeof window !== "undefined" && window.location.pathname === "/dashboard" && p.landing !== "dashboard" && !sessionStorage.getItem("docmind.landed")) {
        sessionStorage.setItem("docmind.landed", "1");
        router.replace("/" + (p.landing === "visuals" && !p.visual_ai ? "dashboard" : p.landing));
      }
    }).catch(() => { setPrefsState(DEFAULT_PREFS); setSelState(readSel(LS)); });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (prefs) applyAppearance(prefs); }, [prefs]);

  // ---- selection
  const setSel = useCallback((fn: string[] | ((s: string[]) => string[])) => setSelState((s) => {
    const next = typeof fn === "function" ? fn(s) : fn;
    try { localStorage.setItem(LS, JSON.stringify(next)); } catch { /* private mode */ }
    return next;
  }), [LS]);
  const toggle = useCallback((id: string) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id])), [setSel]);

  // ---- data
  const refresh = useCallback(async () => {
    try {
      const d = await api<DocMeta[]>("/documents");
      setDocs(d);
      setOffline(false);
      setSel((s) => (s.every((i) => d.some((x) => x.id === i)) ? s : s.filter((i) => d.some((x) => x.id === i)))); // drop deleted documents
    } catch { setOffline(true); }
    api<Status>("/status").then(setStatus).catch(() => {});
    api<Dashboard>("/dashboard").then(setDash).catch(() => {});
  }, [setSel]);
  useEffect(() => { void refresh(); }, [refresh]);

  const busy = pending.length > 0 || docs.some((d) => d.status === "processing" || d.enriching) || status?.llm.state === "loading";
  useEffect(() => {
    const t = setInterval(() => {
      if (polling.current || document.hidden) return;
      polling.current = true;
      refresh().finally(() => { polling.current = false; });
    }, busy ? 1500 : 8000);
    return () => clearInterval(t);
  }, [busy, refresh]);

  // ---- actions
  const upload = useCallback(async (files: File[]) => {
    const items = files.map((f) => ({ f, tmp: "tmp-" + Math.random().toString(36).slice(2), name: f.name, size: f.size, pct: 0 }));
    setPending((p) => [...p, ...items.map(({ tmp, name, size, pct }) => ({ tmp, name, size, pct }))]);
    await Promise.all(items.map(async (it) => {
      try {
        await uploadFile(it.f, (pct) => setPending((p) => p.map((x) => (x.tmp === it.tmp ? { ...x, pct } : x))));
        await refresh();
        setPending((p) => p.filter((x) => x.tmp !== it.tmp));
      } catch (e) {
        const message = e instanceof Error ? e.message : "Upload failed";
        toast.error(`${it.name}: ${message}`);
        setPending((p) => p.filter((x) => x.tmp !== it.tmp));
      }
    }));
  }, [refresh]);

  const remove = useCallback(async (id: string) => {
    await del("/documents/" + id);
    setSel((s) => s.filter((x) => x !== id));
    await refresh();
  }, [refresh, setSel]);

  const removeMany = useCallback(async (ids: string[]) => {
    const res = await Promise.allSettled(ids.map((id) => del("/documents/" + id)));
    const gone = ids.filter((_, i) => res[i].status === "fulfilled");
    setSel((s) => s.filter((x) => !gone.includes(x)));
    await refresh();
    return ids.length - gone.length; // how many failed
  }, [refresh, setSel]);

  const openViewer = useCallback((v: ViewTarget) => {
    if (prefs?.links_new_tab) {
      const box = v.bbox ? `&bbox=${v.bbox.map((n) => Math.round(n)).join(",")}` : "";
      window.open(`/viewer?doc=${encodeURIComponent(v.doc_id)}&page=${v.page}${box}`, "_blank", "noopener");
    } else setViewer(v);
  }, [prefs?.links_new_tab]);
  const closeViewer = useCallback(() => setViewer(null), []);
  const askQuestion = useCallback((q: string) => { try { sessionStorage.setItem("docmind.q", q); } catch { /* ignore */ } router.push("/ask"); }, [router]);

  const ready = useMemo(() => docs.filter((d) => d.status === "ready"), [docs]);
  const selReady = useMemo(() => sel.filter((s) => ready.some((d) => d.id === s)), [sel, ready]);

  if (!prefs) return null; // the shell shows its own loading state until preferences arrive
  return (
    <Ctx.Provider value={{ docs, ready, pending, sel, selReady, setSel, toggle, status, dash, offline, busy, prefs, setPrefs, refresh, upload, remove, removeMany, viewer, openViewer, closeViewer, askQuestion }}>
      {children}
    </Ctx.Provider>
  );
}
