"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Spinner } from "@/components/shared/empty-state";
import { useSession } from "@/providers/session-provider";

/** Entry point: password-reset links arrive as /?reset=TOKEN; everything else goes to the dashboard (or sign-in). */
export default function Home() {
  const router = useRouter();
  const { status } = useSession();
  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get("reset");
    if (token) { sessionStorage.setItem("docmind.reset", token); router.replace("/reset"); return; } // keeps the token out of history
    if (status === "in") router.replace("/dashboard");
    else if (status === "out") router.replace("/login");
  }, [status, router]);
  return <div className="grid min-h-screen place-items-center"><Spinner label="Loading…" /></div>;
}
