"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api, post, setCsrf, setUnauthorizedHandler } from "@/lib/api";
import type { Me, User } from "@/lib/types";

interface SessionCtx {
  status: "loading" | "in" | "out";
  user: User | null;
  recoveryLeft: number;
  reload: () => Promise<void>;
  signedIn: (d: Me) => void;
  signOut: () => Promise<void>;
  /** Called after the account is deleted or the session ended elsewhere. */
  endSession: () => void;
}

const Ctx = createContext<SessionCtx | null>(null);
export const useSession = () => {
  const c = useContext(Ctx);
  if (!c) throw new Error("useSession must be used inside <SessionProvider>");
  return c;
};

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<Pick<SessionCtx, "status" | "user" | "recoveryLeft">>({ status: "loading", user: null, recoveryLeft: 0 });

  const endSession = useCallback(() => {
    setCsrf("");
    try { sessionStorage.removeItem("docmind.q"); } catch { /* storage unavailable */ }
    setState({ status: "out", user: null, recoveryLeft: 0 });
  }, []);
  const signedIn = useCallback((d: Me) => {
    setCsrf(d.csrf);
    setState({ status: "in", user: d.user, recoveryLeft: d.recovery_codes_left ?? 0 });
  }, []);
  const reload = useCallback(async () => {
    try { signedIn(await api<Me>("/auth/me")); } catch { endSession(); }
  }, [signedIn, endSession]);
  const signOut = useCallback(async () => {
    try { await post("/auth/logout"); } catch { /* already signed out */ }
    endSession();
  }, [endSession]);

  useEffect(() => {
    setUnauthorizedHandler(endSession);
    void reload();
    return () => setUnauthorizedHandler(null);
  }, [reload, endSession]);

  const value = useMemo(() => ({ ...state, reload, signedIn, signOut, endSession }), [state, reload, signedIn, signOut, endSession]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
