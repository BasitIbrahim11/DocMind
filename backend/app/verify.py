"""Claim verification: checks statements against the documents and returns a verdict with quoted evidence.
Every quote is re-checked against the document text, so the model cannot cite words that aren't there."""
import re

from . import config, embeddings, evidence, llm, qa, store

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


def _closest_sentence(claim: str, text: str) -> str:
    """The sentence (or table row) of a passage that shares the most words and numbers with the claim: what the no-model checker
    points at, instead of the passage's first 240 characters."""
    want = set(evidence.tokens(claim)) - embeddings.STOP
    parts = [p.strip() for p in re.split(r"(?<=[.!?])\s+|\n+", text) if p.strip()]
    return max(parts, key=lambda p: len(want & set(evidence.tokens(p))), default=text[:240])[:240]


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
                "explanation": f"The closest passage doesn't contain {', '.join(sorted(nums - ev_nums))}.", "quotes": [_closest_sentence(claim, best["text"])]}
    return {"verdict": "supported" if cover >= 0.7 else "partially_supported" if cover >= 0.4 else "not_found",
            "explanation": f"{round(cover * 100)}% of the claim's key terms appear in the closest passage.", "quotes": [_closest_sentence(claim, best["text"])]}


def _norm(s: str) -> str:
    return re.sub(r"\s+", " ", s).strip().lower()


def _evidence(hits: list[dict], quotes: list[str], role: str) -> list[dict]:
    """Each quote that really appears in a retrieved passage, with the page boxes where it is printed. A claim that nothing supports
    has no evidence at all."""
    out = []
    for q in quotes:
        h = next((h for h in hits if _norm(q) and _norm(q) in _norm(h["text"])), None)
        if not h:
            continue
        m = evidence.locate(h["doc_id"], h["page"], q)
        out.append({"doc_id": h["doc_id"], "doc_name": h["doc_name"], "page": h["page"], "quote": q, "role": role,
                    "boxes": m["boxes"] if m else []})
    return out


def verify_claim(claim: str, doc_ids: list[str]) -> dict:
    hits = qa._rerank(claim, store.retrieve(claim, doc_ids, 8))[:5]
    res, method = None, "heuristic"
    if llm.available() and hits:
        ctx = "\n\n".join(f"[{h['doc_name']} | page {h['page']}]\n{h['text'][:1500]}" for h in hits)
        data = llm.chat_json(f"EVIDENCE:\n{ctx}\n\nCLAIM: {claim}\n\n"
                             'Reply as JSON: {"verdict": "supported|partially_supported|contradicted|not_found", "explanation": str, '
                             '"quotes": [the shortest exact quote (one sentence or table row) for each part of the evidence you relied on], "pages": [int]}', SYSTEM, max_tokens=700)
        if data and data.get("verdict") in VERDICTS:
            quotes = [q for q in llm.as_list(data.get("quotes"), 3) if any(_norm(q) and _norm(q) in _norm(h["text"]) for h in hits)]  # drop invented quotes
            res = {"verdict": data["verdict"], "explanation": str(data.get("explanation", ""))[:500], "quotes": quotes}
            if data["verdict"] != "not_found" and not quotes:  # a verdict needs evidence that really exists
                res["verdict"] = "not_found"
                res["explanation"] += " (No verifiable quote was returned, so this is reported as insufficient evidence.)"
            method = "ai"
    res = res or _heuristic(claim, hits)
    if res["verdict"] == "not_found":
        res["quotes"] = []  # nothing supports it, so nothing is shown as evidence
    role = {"supported": "supporting", "partially_supported": "supporting", "contradicted": "contradicting" if method == "ai" else "closest"}.get(res["verdict"])
    ev = _evidence(hits, res["quotes"], role) if role else []
    return {"claim": claim, **res, "method": method, "evidence": ev}


def verify(text: str, doc_ids: list[str]) -> dict:
    results = [verify_claim(c, doc_ids) for c in split_claims(text)]
    tally = {v: sum(1 for r in results if r["verdict"] == v) for v in VERDICTS}
    return {"results": results, "summary": tally, "checked": len(results)}
