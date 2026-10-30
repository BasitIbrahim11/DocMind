"use client";
import { Suspense, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Spinner } from "@/components/shared/empty-state";
import { useSession } from "@/providers/session-provider";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  const { status } = useSession();
  const router = useRouter();
  useEffect(() => { if (status === "in") router.replace("/dashboard"); }, [status, router]);
  if (status !== "out") return <div className="grid min-h-screen place-items-center"><Spinner label="Loading…" /></div>;
  return <Suspense>{children}</Suspense>;
}
