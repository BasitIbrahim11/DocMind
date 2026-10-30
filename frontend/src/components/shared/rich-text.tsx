import { Fragment } from "react";

const inline = (s: string) =>
  s.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((p, i) =>
    p.startsWith("**") && p.endsWith("**") ? <strong key={i}>{p.slice(2, -2)}</strong>
      : p.startsWith("`") && p.endsWith("`") && p.length > 2 ? <code key={i} className="rounded bg-primary-soft px-1.5 py-0.5 text-[0.85em]">{p.slice(1, -1)}</code> : <Fragment key={i}>{p}</Fragment>);

/** Small markdown subset for model answers: paragraphs, bullet / numbered lists, **bold**, `code`. No raw HTML is ever rendered. */
export function RichText({ text, className }: { text: string; className?: string }) {
  const blocks: React.ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const flush = () => {
    if (!list) return;
    const L = list;
    blocks.push(L.ordered
      ? <ol key={blocks.length} className="ml-5 list-decimal space-y-1">{L.items.map((t, i) => <li key={i}>{inline(t)}</li>)}</ol>
      : <ul key={blocks.length} className="ml-5 list-disc space-y-1">{L.items.map((t, i) => <li key={i}>{inline(t)}</li>)}</ul>);
    list = null;
  };
  for (const raw of text.split("\n")) {
    const line = raw.trimEnd();
    const bullet = line.match(/^\s*[-*•]\s+(.*)$/), num = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (bullet || num) {
      const ordered = !!num;
      if (list && list.ordered !== ordered) flush();
      list = list || { ordered, items: [] };
      list.items.push((bullet || num)![1]);
    } else {
      flush();
      if (line.trim()) blocks.push(<p key={blocks.length}>{inline(line.replace(/^#{1,4}\s+/, ""))}</p>);
    }
  }
  flush();
  return <div className={className ?? "space-y-2"}>{blocks}</div>;
}
