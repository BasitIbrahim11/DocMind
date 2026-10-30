"use client";
import { Fragment, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { FileText, Search as SearchIcon, Table2, Image as ImageIcon } from "lucide-react";
import { EmptyState, Spinner } from "@/components/shared/empty-state";
import { Hero } from "@/components/shared/section";
import { MultiDocSelect } from "@/components/shared/doc-select";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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
  const { ready, openViewer, askQuestion } = useWorkspace();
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

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <Hero tag={<><SearchIcon className="h-3.5 w-3.5" />Hybrid semantic search</>} title={<>Find any passage<br />across <span className="text-primary">every document</span></>}>
        Meaning-aware search (neural embeddings + BM25, fused) over text, tables and chart analyses. Results open the exact page with the match highlighted.
      </Hero>
      <Card><CardContent className="space-y-3">
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void run(); }}>
          <div className="relative flex-1"><SearchIcon className="pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-muted-foreground" />
            <input value={q} onChange={(e) => setQ(e.target.value)} autoFocus placeholder="e.g. termination clause, Q3 revenue growth, safety warnings…" aria-label="Search query" maxLength={500}
              className="h-12 w-full rounded-xl border border-input bg-background pl-11 pr-4 text-[15px] shadow-sm focus-visible:border-primary" /></div>
          <Button size="lg" className="h-12 px-6" disabled={busy || !q.trim()}>{busy ? "Searching…" : "Search"}</Button>
        </form>
        <MultiDocSelect docs={ready} value={scope} onChange={setScope} placeholder={`All ${ready.length} documents (click to narrow)`} />
      </CardContent></Card>

      {busy && <Spinner label="Searching your library…" />}
      {err && <p role="alert" className="text-sm font-medium text-destructive">{err}</p>}
      {!busy && hits && (
        hits.length === 0 ? <Card><EmptyState icon={SearchIcon} title="No matches" text={`Nothing in ${searched} document${searched === 1 ? "" : "s"} matched “${last.current}”. Try different words — search understands meaning, not just exact terms.`} /></Card> : (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">{hits.length} passage{hits.length === 1 ? "" : "s"} across {new Set(hits.map((h) => h.doc_id)).size} document{new Set(hits.map((h) => h.doc_id)).size === 1 ? "" : "s"}</p>
            {hits.map((h, i) => {
              const Icon = KIND_ICON[h.kind] || FileText;
              return (
                <Card key={i} className="transition-all hover:border-primary/40 hover:shadow-pop"><CardContent className="space-y-2.5 !py-4">
                  <div className="flex flex-wrap items-center gap-2 text-[13px]">
                    <Icon className="h-4 w-4 text-primary" /><b className="max-w-[320px] truncate">{h.doc_name}</b><Badge variant="outline">p. {h.page}</Badge>{h.kind !== "text" && <Badge variant="info">{h.kind}</Badge>}{h.section && <span className="truncate text-muted-foreground">{h.section.slice(0, 60)}</span>}
                    <span className="ml-auto flex items-center gap-2 text-xs font-semibold text-muted-foreground" title="Relevance"><span className="h-1.5 w-16 overflow-hidden rounded-full bg-secondary"><i className="block h-full rounded-full bg-primary" style={{ width: Math.max(8, h.relevance * 100) + "%" }} /></span>{Math.round(h.relevance * 100)}%</span>
                  </div>
                  <p className="whitespace-pre-line text-sm leading-relaxed text-foreground/90"><Highlight text={h.snippet} terms={h.terms} /></p>
                  <div className="flex gap-2"><Button size="sm" variant="secondary" onClick={() => openViewer({ doc_id: h.doc_id, doc_name: h.doc_name, page: h.page, bbox: h.bbox })}>Open page</Button>
                    <Button size="sm" variant="ghost" onClick={() => askQuestion(`${last.current} (in ${h.doc_name})`)}>Ask about this</Button></div>
                </CardContent></Card>
              );
            })}
          </div>
        )
      )}
      {!busy && !hits && !err && ready.length === 0 && <Card><EmptyState title="No documents to search yet" text="Upload documents and they become searchable as soon as they're indexed." /></Card>}
    </div>
  );
}
