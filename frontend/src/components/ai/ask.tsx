"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { BarChart3, FileText, MessageSquareText, RefreshCw } from "lucide-react";
import { Answer, askDocs, AskBar, Thread, UserBubble, useChat } from "@/components/shared/answer";
import { PageHeader } from "@/components/shared/page";
import { Button } from "@/components/ui/button";
import { Art, FeatureCards, SelectCard } from "./ai-shell";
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

export function Ask() {
  const { user } = useSession();
  const { ready, selReady: sel, setSel, prefs, openViewer } = useWorkspace();
  const router = useRouter();
  const CHAT = `docmind.chat.${user!.id}`;
  const [q, setQ] = useState("");
  const [hint, setHint] = useState("");
  const chat = useChat(askDocs(sel), []);
  const { msgs, setMsgs, busy } = chat;
  const loaded = useRef(false);

  useEffect(() => { // "Save chat history" (Settings): the conversation survives leaving the page
    if (!prefs.save_chat) return;
    try { setMsgs(JSON.parse(localStorage.getItem(CHAT) || "[]") as Msg[]); } catch { /* corrupt entry */ }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    try { if (!loaded.current) { loaded.current = true; return; } if (prefs.save_chat && msgs.length) localStorage.setItem(CHAT, JSON.stringify(msgs.slice(-60))); else localStorage.removeItem(CHAT); } catch { /* storage unavailable */ }
  }, [msgs, prefs.save_chat, CHAT]);

  const send = async (text: string) => {
    if (!text.trim() || busy) return;
    if (!sel.length) return setHint("Select at least one document first.");
    setHint(""); setQ("");
    const r = await chat.send(text);
    if (r?.sources?.[0] && r.grounded !== false) openViewer({ doc_id: r.sources[0].doc_id, doc_name: r.sources[0].doc_name, page: r.sources[0].page, bbox: r.sources[0].bbox });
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
        {!started ? (
          <div className="mx-auto max-w-4xl space-y-5">
            <PageHeader icon={MessageSquareText} title="Ask & Reason" description="Answers, insights and explanations grounded in your documents — with page-level citations." />
            <section className="surface flex items-center justify-between gap-6 card-pad">
              <div className="space-y-3">
                <h2 className="text-[30px] font-extrabold leading-[1.1] tracking-tight md:text-[36px]">Turn your documents<br />into <span className="text-primary">answers.</span></h2>
                <p className="max-w-lg text-[15px] text-muted-foreground">Select one or more documents and get summaries, insights, or detailed explanations — grounded in the text, tables and charts.</p>
              </div>
              <Art src="/ask-art.png" className="hidden h-44 shrink-0 lg:block" />
            </section>
            <SelectCard docs={ready} value={sel} onChange={change} hint={hint} count subtitle="Choose one or more documents from your library" />
            {ready.length === 0 && <p className="text-center text-sm text-muted-foreground">No documents are ready yet. <button className="font-semibold text-primary hover:underline" onClick={() => router.push("/documents")}>Upload one</button> to get started.</p>}
            <FeatureCards items={FEATURES} onPick={(t) => (sel.length ? void send(PROMPTS[t]) : setHint("Select at least one document first."))} />
          </div>
        ) : (
          <div className="mx-auto max-w-4xl space-y-5">
            <PageHeader icon={MessageSquareText} title="Ask & Reason" description="Answers, insights and explanations grounded in your documents." />
            <div className="flex flex-wrap items-start gap-3">
              <SelectCard docs={ready} value={sel} onChange={change} hint={hint} count className="min-w-[280px] flex-1 !p-4" />
              <Button variant="secondary" onClick={() => { setMsgs([]); setHint(""); }}><RefreshCw />New conversation</Button>
            </div>
            <Thread msgs={msgs} busy={busy} onFollow={(f) => void send(f)} />
          </div>
        )}
      </div>
      <AskBar value={q} onChange={(v) => { setQ(v); if (hint) setHint(""); }} onSend={() => void send(q)} busy={busy} placeholder="Ask a question about your selected document(s)…" />
    </div>
  );
}

export { Answer, UserBubble };
