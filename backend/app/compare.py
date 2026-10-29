"""Document comparison: page alignment + line-level diff (+ optional LLM summary)."""
import difflib

import numpy as np

from . import embeddings, llm, store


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
        added, removed = [], []
        for d in difflib.ndiff(la, lb):
            if d.startswith("+ "):
                added.append(d[2:])
            elif d.startswith("- "):
                removed.append(d[2:])
        pairs.append({"a_page": i + 1, "b_page": j + 1, "similarity": round(float(sim[i][j]), 3),
                      "added": added, "removed": removed, "changed": bool(added or removed)})
    for j in range(len(pb)):
        if j not in used:
            pairs.append({"a_page": None, "b_page": j + 1, "similarity": 0, "added": pb[j].splitlines()[:20], "removed": []})

    overall = round(difflib.SequenceMatcher(None, "\n".join(pa), "\n".join(pb), autojunk=True).quick_ratio(), 3)
    changed = [p for p in pairs if p.get("changed") or p["a_page"] is None or p["b_page"] is None]
    summary = None
    if summarize and changed and llm.available():
        digest = "\n".join(f"A p{p['a_page']} vs B p{p['b_page']}: +{p['added'][:6]} -{p['removed'][:6]}" for p in changed[:15])
        summary = llm.chat("Summarize the key differences between two document versions from this diff:\n" + digest, max_tokens=500)
    return {"similarity": overall, "pages": pairs, "changed_pages": len(changed), "summary": summary}


def ask(a_id: str, b_id: str, question: str, history: list[dict] | None = None) -> dict:
    """Answer a free-form question that compares two documents."""
    from . import insights, qa
    if not store.load(a_id) or not store.load(b_id):
        raise KeyError("document not ready")
    na, nb = store.get_meta(a_id)["name"], store.get_meta(b_id)["name"]
    ha = qa._rerank(question, store.retrieve(question, [a_id], 8))[:5]
    hb = qa._rerank(question, store.retrieve(question, [b_id], 8))[:5]
    srcs = [dict(s, side="A") for s in qa._sources(ha)] + [dict(s, side="B") for s in qa._sources(hb)]
    if llm.available():
        diff = compare(a_id, b_id, summarize=False)
        digest = "\n".join(f"A p{p['a_page']} vs B p{p['b_page']}: +{p['added'][:5]} -{p['removed'][:5]}"
                           for p in diff["pages"] if p.get("changed") or not p["a_page"] or not p["b_page"])[:5000]
        fmt = lambda hs: "\n".join(f"[p{h['page']} {h['kind']}] {h['text'][:1200]}" for h in hs)
        prompt = (f"DOCUMENT A ({na}):\n{insights.context_for(a_id, 3500)}\n\nRELEVANT EXCERPTS A:\n{fmt(ha)}\n\n"
                  f"DOCUMENT B ({nb}):\n{insights.context_for(b_id, 3500)}\n\nRELEVANT EXCERPTS B:\n{fmt(hb)}\n\n"
                  f"PAGE-LEVEL DIFF (similarity {diff['similarity']}):\n{digest}\n\n"
                  + "".join(f"Q: {t['q'][:300]}\nA: {t['a'][:500]}\n" for t in (history or [])[-4:]) +
                  f"\nComparison question: {question}\n\nReply as JSON: {{\"reasoning_steps\": [str], \"answer\": str, "
                  '"comparison": [{"aspect": str, "a": str, "b": str, "verdict": str}], "follow_ups": [str]}')
        imgs = [b for b in (store.page_image(h["doc_id"], h["page"]) for h in (ha[:1] + hb[:1])) if b]
        data = llm.parse_json(llm.chat(prompt, qa.REASON_SYSTEM.replace("the ENTIRE document(s)", "BOTH documents (A and B)") +
                                       " Compare the documents explicitly, citing A/B and page numbers.",
                                       images=imgs, json_mode=True, max_tokens=2500))
        if data and data.get("answer"):
            return {"answer": str(data["answer"]), "reasoning": llm.as_list(data.get("reasoning_steps"), 8),
                    "comparison": [r for r in (data.get("comparison") or []) if isinstance(r, dict)] if isinstance(data.get("comparison"), list) else [],
                    "follow_ups": llm.as_list(data.get("follow_ups"), 3),
                    "sources": srcs, "mode": "vlm" if imgs else "llm"}
    ea = qa._extractive(question, ha) if ha else "No relevant content found."
    eb = qa._extractive(question, hb) if hb else "No relevant content found."
    return {"answer": f"Document A ({na}): {ea}\n\nDocument B ({nb}): {eb}\n\nConnect a vision/language model for deeper "
                      "comparative reasoning.", "reasoning": [], "comparison": [{"aspect": question, "a": ea, "b": eb, "verdict": ""}],
            "follow_ups": [], "sources": srcs, "mode": "extractive"}
