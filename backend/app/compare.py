"""Document comparison: page alignment + line-level diff (+ optional LLM summary)."""
import difflib

import numpy as np

from . import embeddings, evidence, llm, store


SHOWN = 12  # diff lines per page the UI lists; only those get evidence boxes


def _located(doc_id: str, page: int | None, lines: list[str]) -> list[list[list[float]]]:
    """Boxes for each of the first SHOWN lines (an empty list where the line can't be pinned down)."""
    return [evidence.locate_line(doc_id, page, ln) if page else [] for ln in lines[:SHOWN]]


def _evidence_row(doc_id: str, side: str, page, quote) -> dict | None:
    try:
        page = int(page)
    except (TypeError, ValueError):
        return None
    m = evidence.locate(doc_id, page, str(quote)) if quote and str(quote).strip() else None
    return {"doc_id": doc_id, "side": side, "page": page, "boxes": m["boxes"], "quote": str(quote)} if m else None


def _attributed(doc_id: str, side: str, hits: list[dict], text: str) -> dict | None:
    """The passage of that document an extractive answer was quoted from."""
    m = next(iter(evidence.attribute(text, [(h["doc_id"], h["page"]) for h in hits])), None) if hits else None
    return {"doc_id": doc_id, "side": side, "page": m["page"], "boxes": m["boxes"], "quote": m["sentence"]} if m else None


def _figure_row(doc_id: str, side: str, hits: list[dict], cell) -> dict | None:
    """When the model gave no usable quote: the figure a table cell states ("$120 million"), if it is printed on a page it was shown."""
    found = evidence.figures(str(cell or ""), [(h["doc_id"], h["page"]) for h in hits], limit=1) if hits else []
    return {"doc_id": doc_id, "side": side, "page": found[0]["page"], "boxes": found[0]["boxes"], "quote": found[0]["phrase"]} if found else None


def compare(a_id: str, b_id: str, summarize: bool = True) -> dict:
    A, B = store.load(a_id), store.load(b_id)
    if not A or not B:
        raise KeyError("document not ready")
    pa = [store.page_text(a_id, i + 1) for i in range(len(A["pages"]))]
    pb = [store.page_text(b_id, i + 1) for i in range(len(B["pages"]))]
    ea, eb = embeddings.embed(pa), embeddings.embed(pb)
    sim = ea @ eb.T if len(pa) and len(pb) else np.zeros((0, 0))

    pairs, used = [], set()
    for i in range(len(pa)):
        order = np.argsort(-sim[i])
        j = next((int(x) for x in order if int(x) not in used and sim[i][x] > 0.5), None)
        if j is None:
            pairs.append({"a_page": i + 1, "b_page": None, "similarity": 0, "removed": pa[i].splitlines()[:20], "added": []})
            continue
        used.add(j)
        la, lb = pa[i].splitlines(), pb[j].splitlines()
        added, removed, common = [], [], []
        for d in difflib.ndiff(la, lb):
            if d.startswith("+ "):
                added.append(d[2:])
            elif d.startswith("- "):
                removed.append(d[2:])
            elif d.startswith("  ") and len(d[2:].strip()) >= 25:
                common.append(d[2:])
        pairs.append({"a_page": i + 1, "b_page": j + 1, "similarity": round(float(sim[i][j]), 3),
                      "added": added, "removed": removed, "changed": bool(added or removed),
                      "common": [{"text": t, "a_boxes": evidence.locate_line(a_id, i + 1, t), "b_boxes": evidence.locate_line(b_id, j + 1, t)}
                                 for t in common[:4]]})
    for j in range(len(pb)):
        if j not in used:
            pairs.append({"a_page": None, "b_page": j + 1, "similarity": 0, "added": pb[j].splitlines()[:20], "removed": []})

    overall = round(difflib.SequenceMatcher(None, "\n".join(pa), "\n".join(pb), autojunk=True).quick_ratio(), 3)
    changed = [p for p in pairs if p.get("changed") or p["a_page"] is None or p["b_page"] is None]
    for p in changed:  # where each listed line is printed (A holds the removed lines, B the added ones)
        p["removed_boxes"] = _located(a_id, p["a_page"], p["removed"])
        p["added_boxes"] = _located(b_id, p["b_page"], p["added"])
    summary = None
    if summarize and changed and llm.available():
        digest = "\n".join(f"A p{p['a_page']} vs B p{p['b_page']}: +{p['added'][:6]} -{p['removed'][:6]}" for p in changed[:15])
        summary = llm.chat("Summarize the key differences between two document versions from this diff:\n" + digest, max_tokens=500)
    return {"similarity": overall, "pages": pairs, "changed_pages": len(changed), "summary": summary}


def ask(a_id: str, b_id: str, question: str, history: list[dict] | None = None, length: str = "balanced") -> dict:
    """Answer a free-form question that compares two documents. Every source and table row says which document it is from."""
    from . import insights, qa
    if not store.load(a_id) or not store.load(b_id):
        raise KeyError("document not ready")
    L = qa.LENGTHS.get(length, qa.LENGTHS["balanced"])
    na, nb = store.get_meta(a_id)["name"], store.get_meta(b_id)["name"]
    ha = qa._rerank(question, store.retrieve(question, [a_id], 8))[:5]
    hb = qa._rerank(question, store.retrieve(question, [b_id], 8))[:5]
    side = {a_id: "A", b_id: "B"}
    if llm.available():
        diff = compare(a_id, b_id, summarize=False)
        digest = "\n".join(f"A p{p['a_page']} vs B p{p['b_page']}: +{p['added'][:5]} -{p['removed'][:5]}"
                           for p in diff["pages"] if p.get("changed") or not p["a_page"] or not p["b_page"])[:5000]
        fmt = lambda hs, s: "\n".join(f"[{s} p{h['page']} {h['kind']}] {h['text'][:1200]}" for h in hs)
        prompt = (f"DOCUMENT A ({na}):\n{insights.context_for(a_id, 3500)}\n\nRELEVANT EXCERPTS A:\n{fmt(ha, 'A')}\n\n"
                  f"DOCUMENT B ({nb}):\n{insights.context_for(b_id, 3500)}\n\nRELEVANT EXCERPTS B:\n{fmt(hb, 'B')}\n\n"
                  f"PAGE-LEVEL DIFF (similarity {diff['similarity']}):\n{digest}\n\n"
                  + "".join(f"Q: {t['q'][:300]}\nA: {t['a'][:500]}\n" for t in (history or [])[-4:]) +
                  f"\nComparison question: {question}\n\nReply as JSON: {{\"reasoning_steps\": [str], \"answer\": str, "
                  '"comparison": [{"aspect": str, "a": str, "b": str, "verdict": str, "a_page": int|null, "a_quote": str|null, '
                  '"b_page": int|null, "b_quote": str|null}], "follow_ups": [str], '
                  '"evidence": up to 4 EXACT word-for-word quotes (max 30 words) as {"doc": "A" or "B", "page": int, "quote": str}}. '
                  'For each table row give the page and an exact quote from A and from B where the document states it, else null.')
        imgs = [b for b in (store.page_image(h["doc_id"], h["page"]) for h in (ha[:1] + hb[:1])) if b]
        data = llm.chat_json(prompt, qa.REASON_SYSTEM.replace("the ENTIRE document(s)", "BOTH documents (A and B)") +
                             " Compare the documents explicitly, citing A/B and page numbers. " + L["rule"], imgs, max_tokens=L["tokens"] + 1000)
        if data and data.get("answer"):
            answer = str(data["answer"])
            rows = [r for r in (data.get("comparison") or []) if isinstance(r, dict)] if isinstance(data.get("comparison"), list) else []
            quotes = list(data.get("evidence") or []) if isinstance(data.get("evidence"), list) else []
            for r in rows:  # a row's "A" / "B" cell links to its source only when the quoted text is really on that page
                r["a_evidence"] = _evidence_row(a_id, "A", r.pop("a_page", None), r.pop("a_quote", None)) or _figure_row(a_id, "A", ha, r.get("a"))
                r["b_evidence"] = _evidence_row(b_id, "B", r.pop("b_page", None), r.pop("b_quote", None)) or _figure_row(b_id, "B", hb, r.get("b"))
                quotes += [{"doc": e["side"], "page": e["page"], "quote": e["quote"]} for e in (r["a_evidence"], r["b_evidence"]) if e]
            return {"answer": answer, "reasoning": llm.as_list(data.get("reasoning_steps"), 8), "comparison": rows,
                    "follow_ups": llm.as_list(data.get("follow_ups"), 3), "mode": "vlm" if imgs else "llm",
                    "sources": evidence.build_sources(ha + hb, answer, quotes, None, side)}
    ea = qa._extractive(question, ha, L["sentences"]) if ha else "No relevant content found."
    eb = qa._extractive(question, hb, L["sentences"]) if hb else "No relevant content found."
    answer = f"Document A ({na}): {ea}\n\nDocument B ({nb}): {eb}\n\nConnect a vision/language model for deeper comparative reasoning."
    return {"answer": answer, "reasoning": [], "follow_ups": [], "mode": "extractive",
            "comparison": [{"aspect": question, "a": ea, "b": eb, "verdict": "", "a_evidence": _attributed(a_id, "A", ha, ea), "b_evidence": _attributed(b_id, "B", hb, eb)}],
            "sources": evidence.build_sources(ha + hb, answer, [], None, side)}
