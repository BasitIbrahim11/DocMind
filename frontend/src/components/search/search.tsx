"use client";
import { EvidenceButton } from "@/components/evidence/evidence-button";
import { Fragment, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { BookOpenCheck, FileText, Layers, Search as SearchIcon, Sparkles, Table2, Target, Image as ImageIcon } from "lucide-react";
import { EmptyState, Spinner } from "@/components/shared/empty-state";
import { Page, SectionCard } from "@/components/shared/page";
import { SearchArt } from "@/components/illustrations/scenes";
import { StatCard } from "@/components/shared/section";
import { MultiDocSelect } from "@/components/shared/doc-select";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { post } from "@/lib/api";
import type { SearchHit } from "@/lib/types";
import { useWorkspace } from "@/providers/workspace-provider";

const KIND_ICON: Record<string, typeof FileText> = { text: FileText, table: Table2, figure: ImageIcon };

function Highlight({ text, terms }: { text: string; terms: string[] }) {
  if (!terms.length) return <>{text}</>;
  const re = new RegExp(`(${terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "gi");
  return <>{text.split(re).map((p, i) => (i % 2 ? <mark key={i} className="rounded bg-warning/25 px-0.5 text-foreground">{p}</mark> : <Fragment key={i}>{p}</Fragment>))}</>;
}

export function Search() {
  const { ready, askQuestion } = useWorkspace();
  const params = useSearchParams();
  const [q, setQ] = useState(params.get("q") || "");
  const [scope, setScope] = useState<string[]>([]);
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [searched, setSearched] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const last = useRef("");

  const run = async (query = q) => {
    const text = query.trim();
    if (!text) return;
    last.current = text; setBusy(true); setErr("");
    try {
      const r = await post<{ results: SearchHit[]; searched: number }>("/search", { query: text, doc_ids: scope.length ? scope : null, top_k: 20 });
      setHits(r.results); setSearched(r.searched);
    } catch (e) { setErr(e instanceof Error ? e.message : "Search failed"); }
    setBusy(false);
  };
  useEffect(() => { if (params.get("q")) void run(params.get("q")!); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const docs = hits ? new Set(hits.map((h) => h.doc_id)).size : 0;
  const located = hits ? hits.filter((h) => h.boxes.length).length : 0;
  const best = hits?.length ? Math.max(...hits.map((h) => h.relevance)) : 0;
  const tips: [typeof Sparkles, string, string][] = [
    [Sparkles, "Meaning, not just words", "Neural embeddings and BM25 are fused, so “cost of cancelling” finds a termination clause."],
    [Layers, "Text, tables and charts", "Passages, table rows and chart analyses from every ready document are searched together."],
    [Target, "Straight to the evidence", "Evidence opens the page with the matching words highlighted where they are printed."],
  ];

  return (
    <Page icon={SearchIcon} hue="sky" eyebrow="Search" art={<SearchArt className="w-full" />} width="max-w-[1800px]" title="Find any passage, instantly."
      description="Meaning-aware search over the text, tables and chart analyses of your whole library. Every result opens on the exact page, with the matching words highlighted.">
      <SectionCard icon={SearchIcon} title="Search your library" description="Ask in your own words, or narrow the search to chosen documents." bodyClassName="space-y-3">
        <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(e) => { e.preventDefault(); void run(); }}>
          <div className="relative flex-1"><SearchIcon className="pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-muted-foreground" />
            <input value={q} onChange={(e) => setQ(e.target.value)} autoFocus placeholder="e.g. termination clause, Q3 revenue growth, safety warnings…" aria-label="Search query" maxLength={500}
              className="h-12 w-full rounded-xl border border-input bg-background pl-11 pr-4 text-[15px] shadow-sm focus-visible:border-primary" /></div>
          <Button size="lg" className="h-12 px-8" disabled={busy || !q.trim()}>{busy ? "Searching…" : "Search"}</Button>
        </form>
        <MultiDocSelect docs={ready} value={scope} onChange={setScope} placeholder={`All ${ready.length} documents (click to narrow)`} />
      </SectionCard>

      {busy && <Spinner label="Searching your library…" />}
      {err && <p role="alert" className="text-sm font-medium text-destructive">{err}</p>}
      {!busy && hits && (
        hits.length === 0 ? <Card><EmptyState icon={SearchIcon} title="No matches" text={`Nothing in ${searched} document${searched === 1 ? "" : "s"} matched “${last.current}”. Try different words — search understands meaning, not just exact terms.`} /></Card> : (
          <>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <StatCard icon={BookOpenCheck} tint="primary" label="Passages found" value={hits.length} hint={`for “${last.current}”`} />
              <StatCard icon={FileText} tint="blue" label="Documents" value={docs} hint={`of ${searched} searched`} />
              <StatCard icon={Target} tint="green" label="With highlights" value={located} hint="Evidence marks the exact words" />
              <StatCard icon={Sparkles} tint="purple" label="Best match" value={`${Math.round(best * 100)}%`} hint="Relevance of the top result" />
            </div>
            <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
              {hits.map((h, i) => {
                const Icon = KIND_ICON[h.kind] || FileText;
                return (
                  <article key={i} className="surface flex min-w-0 flex-col gap-3 p-5 transition-all hover:border-primary/40 hover:shadow-pop">
                    <header className="flex items-start gap-3">
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary"><Icon className="h-5 w-5" /></span>
                      <div className="min-w-0 flex-1"><b className="block truncate text-sm" title={h.doc_name}>{h.doc_name}</b>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5"><Badge variant="outline">Page {h.page}</Badge>{h.kind !== "text" && <Badge variant="info">{h.kind}</Badge>}</div></div>
                      <span className="flex shrink-0 flex-col items-end gap-1 text-xs font-bold tabular-nums" title="Relevance">{Math.round(h.relevance * 100)}%<span className="h-1.5 w-14 overflow-hidden rounded-full bg-secondary"><i className="block h-full rounded-full bg-primary" style={{ width: Math.max(8, h.relevance * 100) + "%" }} /></span></span>
                    </header>
                    {h.section && <small className="truncate text-xs text-muted-foreground">{h.section.slice(0, 80)}</small>}
                    <p className="line-clamp-6 flex-1 whitespace-pre-line text-sm leading-relaxed text-foreground/90"><Highlight text={h.snippet} terms={h.terms} /></p>
                    <footer className="flex flex-wrap gap-2 border-t pt-3"><EvidenceButton items={[{ doc_id: h.doc_id, doc_name: h.doc_name, page: h.page, boxes: h.boxes, quote: h.snippet }]} label={h.boxes.length ? "Evidence" : "Open page"} />
                      <Button size="sm" variant="ghost" onClick={() => askQuestion(`${last.current} (in ${h.doc_name})`)}>Ask about this</Button></footer>
                  </article>
                );
              })}
            </div>
          </>
        )
      )}
      {!busy && !hits && !err && (
        ready.length === 0 ? <Card><EmptyState title="No documents to search yet" text="Upload documents and they become searchable as soon as they're indexed." /></Card> : (
          <div className="grid gap-4 md:grid-cols-3">{tips.map(([Icon, title, text]) => (
            <div key={title} className="surface flex gap-4 p-5"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary"><Icon className="h-5 w-5" /></span><div><b className="block text-sm">{title}</b><p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">{text}</p></div></div>))}</div>
        )
      )}
    </Page>
  );
}
