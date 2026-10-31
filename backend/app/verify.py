"""Claim verification: checks statements against the documents and returns a verdict with quoted evidence.
Every quote is re-checked against the document text, so the model cannot cite words that aren't there."""
import re

from . import config, embeddings, llm, qa, store

VERDICTS = ("supported", "partially_supported", "contradicted", "not_found")
SYSTEM = ("You are a meticulous fact-checker. Judge the CLAIM only against the EVIDENCE excerpts. "
          "supported = the evidence states it; partially_supported = some parts are stated, others are not or differ; "
          "contradicted = the evidence states something incompatible (e.g. a different number or date); "
          "not_found = the evidence says nothing about it. Never use outside knowledge. Quote evidence exactly.")


def split_claims(text: str) -> list[str]:
    """One claim per line; a long paragraph is split into sentences."""
    lines = [re.sub(r"^\s*(?:[-*•]|\d+[.)])\s*", "", ln).strip() for ln in text.splitlines() if ln.strip()]
    claims = []
    for ln in lines:
        claims += [s.strip() for s in re.split(r"(?<=[.!?])\s+(?=[A-Z0-9])", ln)] if len(ln) > 220 else [ln]
    return [c for c in claims if len(c) > 5][:12]


def _numbers(t: str) -> set[str]:
    return qa._numbers(t)


def _heuristic(claim: str, hits: list[dict]) -> dict:
    """No model: compare keywords and numbers with the best passage. Conservative: numbers that never appear → contradicted/not_found."""
    if not hits or hits[0]["relevance"] < config.MIN_EVIDENCE:
        return {"verdict": "not_found", "explanation": "No passage in the selected documents addresses this claim.", "quotes": []}
    best = hits[0]
    nums, ev_nums = _numbers(claim), _numbers(best["text"])
    kw = set(embeddings.keywords(claim))
    cover = len(kw & set(embeddings.keywords(best["text"]))) / (len(kw) or 1)
    if nums and not nums <= ev_nums:
        return {"verdict": "contradicted" if cover >= 0.5 else "not_found",
                "explanation": f"The closest passage doesn't contain {', '.join(sorted(nums - ev_nums))}.", "quotes": [best["text"][:240]]}
    return {"verdict": "supported" if cover >= 0.7 else "partially_supported" if cover >= 0.4 else "not_found",
            "explanation": f"{round(cover * 100)}% of the claim's key terms appear in the closest passage.", "quotes": [best["text"][:240]]}


def _norm(s: str) -> str:
    return re.sub(r"\s+", " ", s).strip().lower()


def verify_claim(claim: str, doc_ids: list[str]) -> dict:
    hits = qa._rerank(claim, store.retrieve(claim, doc_ids, 8))[:5]
    res, method = None, "heuristic"
    if llm.available() and hits:
        ctx = "\n\n".join(f"[{h['doc_name']} | page {h['page']}]\n{h['text'][:1500]}" for h in hits)
        data = llm.chat_json(f"EVIDENCE:\n{ctx}\n\nCLAIM: {claim}\n\n"
                             'Reply as JSON: {"verdict": "supported|partially_supported|contradicted|not_found", "explanation": str, '
                             '"quotes": [exact short quotes from the evidence], "pages": [int]}', SYSTEM, max_tokens=700)
        if data and data.get("verdict") in VERDICTS:
            corpus = _norm(" ".join(h["text"] for h in hits))
            quotes = [q for q in llm.as_list(data.get("quotes"), 3) if _norm(q) and _norm(q) in corpus]  # drop invented quotes
            res = {"verdict": data["verdict"], "explanation": str(data.get("explanation", ""))[:500], "quotes": quotes}
            if data["verdict"] in ("supported", "contradicted") and not quotes:  # a strong verdict needs evidence that really exists
                res["verdict"] = "partially_supported" if data["verdict"] == "supported" else "not_found"
                res["explanation"] += " (No verifiable quote was returned, so the verdict was downgraded.)"
            method = "ai"
    res = res or _heuristic(claim, hits)
    return {"claim": claim, **res, "method": method, "sources": qa._sources(hits[:3])}


def verify(text: str, doc_ids: list[str]) -> dict:
    results = [verify_claim(c, doc_ids) for c in split_claims(text)]
    tally = {v: sum(1 for r in results if r["verdict"] == v) for v in VERDICTS}
    return {"results": results, "summary": tally, "checked": len(results)}
