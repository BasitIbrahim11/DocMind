"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { BarChart3, FileText, MessageSquareText, RefreshCw } from "lucide-react";
import { askDocs, AskBar, Thread, useChat } from "@/components/shared/answer";
import { HeroCard } from "@/components/shared/hero";
import { PageHeader } from "@/components/shared/page";
import { AskArt } from "@/components/illustrations/scenes";
import { Button } from "@/components/ui/button";
import { FeatureCards, SelectCard } from "./ai-shell";
import type { Msg } from "@/lib/types";
import { useSession } from "@/providers/session-provider";
import { useWorkspace } from "@/providers/workspace-provider";

const FEATURES: [typeof FileText, string, string, string][] = [
  [MessageSquareText, "#7c5cf0", "Answer questions", "Get accurate answers from your documents"],
  [FileText, "#22a06b", "Summarize content", "Quickly understand long documents"],
  [BarChart3, "#3b82f6", "Analyze tables & charts", "Extract insights from data and figures"],
];
const PROMPTS: Record<string, string> = {
  "Answer questions": "What are the most important insights and risks in these documents?",
  "Summarize content": "Summarize these documents in 5 bullet points.",
  "Analyze tables & charts": "Which tables and charts best support the main conclusions, and what do they show?",
};

/** Ask & Reason: one full-width column — hero, document picker, conversation, and the question bar pinned below. */
export function Ask() {
  const { user } = useSession();
  const { ready, selReady: sel, setSel, prefs } = useWorkspace();
  const router = useRouter();
  const CHAT = `docmind.chat.${user!.id}`;
  const [q, setQ] = useState("");
  const [hint, setHint] = useState("");
  const chat = useChat(askDocs(sel, prefs.answer_length), []);
  const { msgs, setMsgs, busy } = chat;
  const loaded = useRef(false);

  useEffect(() => { // "Save chat history" (Settings): the conversation survives leaving the page
    if (!prefs.save_chat) return;
    try { setMsgs(JSON.parse(localStorage.getItem(CHAT) || "[]") as Msg[]); } catch { /* corrupt entry */ }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    try { if (!loaded.current) { loaded.current = true; return; } if (prefs.save_chat && msgs.length) localStorage.setItem(CHAT, JSON.stringify(msgs.slice(-60))); else localStorage.removeItem(CHAT); } catch { /* storage unavailable */ }
  }, [msgs, prefs.save_chat, CHAT]);

  // An answer never opens the viewer by itself: the Evidence button on each citation does.
  const send = async (text: string) => {
    if (!text.trim() || busy) return;
    if (!sel.length) return setHint("Select at least one document first.");
    setHint(""); setQ("");
    await chat.send(text);
  };
  useEffect(() => { // a question sent from the command menu or from Insights
    const pre = sessionStorage.getItem("docmind.q");
    if (!pre) return;
    sessionStorage.removeItem("docmind.q");
    if (sel.length) void send(pre); else { setQ(pre); setHint("Select at least one document, then press Ask."); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const change = (ids: string[]) => { setSel(ids); if (ids.length) setHint(""); };
  const started = msgs.length > 0;
  return (
    <div className="flex h-full flex-col">
      <div className="flex-1 overflow-y-auto px-4 py-6 md:px-8">
        <div className="w-full space-y-5">
          {!started ? (
            <>
              <HeroCard icon={MessageSquareText} hue="violet" eyebrow="Ask & Reason" art={<AskArt className="w-full" />}
                title={<>Turn your documents<br />into <span className="text-primary">answers.</span></>}
                description="Select one or more documents and get summaries, insights or detailed explanations — grounded in the text, tables and charts, with an Evidence button on every citation." />
              <SelectCard docs={ready} value={sel} onChange={change} hint={hint} count subtitle="Choose one or more documents from your library" />
              {ready.length === 0 && <p className="text-center text-sm text-muted-foreground">No documents are ready yet. <button className="font-semibold text-primary hover:underline" onClick={() => router.push("/documents")}>Upload one</button> to get started.</p>}
              <FeatureCards items={FEATURES} onPick={(t) => (sel.length ? void send(PROMPTS[t]) : setHint("Select at least one document first."))} />
            </>
          ) : (
            <>
              <PageHeader icon={MessageSquareText} title="Ask & Reason" description="Answers, insights and explanations grounded in your documents." actions={<Button variant="secondary" onClick={() => { setMsgs([]); setHint(""); }}><RefreshCw />New conversation</Button>} />
              <SelectCard docs={ready} value={sel} onChange={change} hint={hint} count className="!p-4" />
              <Thread msgs={msgs} busy={busy} onFollow={(f) => void send(f)} />
            </>
          )}
        </div>
      </div>
      <AskBar value={q} onChange={(v) => { setQ(v); if (hint) setHint(""); }} onSend={() => void send(q)} busy={busy} placeholder="Ask a question about your selected document(s)…" />
    </div>
  );
}
