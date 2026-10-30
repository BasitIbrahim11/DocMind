"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/layout/app-shell";
import { Spinner } from "@/components/shared/empty-state";
import { useSession } from "@/providers/session-provider";
import { WorkspaceProvider } from "@/providers/workspace-provider";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const { status } = useSession();
  const router = useRouter();
  useEffect(() => { if (status === "out") router.replace("/login"); }, [status, router]);
  if (status !== "in") return <div className="grid min-h-screen place-items-center"><Spinner label="Loading your workspace…" /></div>;
  return <WorkspaceProvider><AppShell>{children}</AppShell></WorkspaceProvider>;
}
