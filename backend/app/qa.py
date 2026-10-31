"""Question answering: hybrid retrieval, optional VLM reasoning, safe calculation, grounding/hallucination checks."""
import ast
import operator as op
import re

from . import config, embeddings, llm, store

NO_INFO = "The uploaded document(s) do not contain enough information to answer this question."
_OPS = {ast.Add: op.add, ast.Sub: op.sub, ast.Mult: op.mul, ast.Div: op.truediv, ast.Pow: op.pow,
        ast.USub: op.neg, ast.UAdd: op.pos, ast.Mod: op.mod}


def safe_eval(expr: str) -> float | None:
    def ev(n):
        if isinstance(n, ast.Expression):
            return ev(n.body)
        if isinstance(n, ast.Constant) and isinstance(n.value, (int, float)):
            return n.value
        if isinstance(n, ast.BinOp) and type(n.op) in _OPS:
            a, b = ev(n.left), ev(n.right)
            if isinstance(n.op, ast.Pow) and abs(b) > 10:
                raise ValueError
            return _OPS[type(n.op)](a, b)
        if isinstance(n, ast.UnaryOp) and type(n.op) in _OPS:
            return _OPS[type(n.op)](ev(n.operand))
        raise ValueError
    try:
        return ev(ast.parse(expr.replace(",", "").replace("$", "").replace("%", "/100"), mode="eval"))
    except Exception:
        return None


def _is_calculation(expr: str) -> bool:
    return bool(re.search(r"\d\s*[-+*/%^]\s*[\d(]|\)\s*[-+*/%^]", expr))


def _numbers(t: str) -> set[str]:
    return {n.replace(",", "").rstrip(".") for n in re.findall(r"\d[\d,]*\.?\d*", t)}


def grounding(answer: str, context: str) -> float:
    """Fraction of the answer's content words/numbers supported by the retrieved evidence (0..1)."""
    ctx = set(embeddings.keywords(context)) | _numbers(context)
    toks = [w for w in embeddings.keywords(answer)] + list(_numbers(answer))
    if not toks:
        return 0.0
    return sum(1 for t in toks if t in ctx) / len(toks)


def _rerank(question: str, hits: list[dict]) -> list[dict]:
    qk = set(embeddings.keywords(question))
    for h in hits:
        ck = set(embeddings.keywords(h["text"] + " " + h["section"]))
        h["overlap"] = len(qk & ck) / len(qk) if qk else 0
        h["relevance"] = 0.5 * max(h["score"], 0) + 0.5 * h["overlap"]
    return sorted(hits, key=lambda h: -h["relevance"])


def _extractive(question: str, hits: list[dict]) -> str:
    qk = set(embeddings.keywords(question))
    sents = []
    for h in hits[:4]:
        for s in re.split(r"(?<=[.!?])\s+|\n", h["text"]):
            if len(s.strip()) > 15:
                sc = len(qk & set(embeddings.keywords(s))) / (len(qk) or 1)
                sents.append((sc, s.strip(), h))
    sents.sort(key=lambda x: -x[0])
    return " ".join(f"{s} (p.{h['page']})" for sc, s, h in sents[:3] if sc > 0) or hits[0]["text"][:400]


SYSTEM = ("You are DocMind, a document analyst. Answer ONLY from the provided evidence (text excerpts and page images). "
          "If the evidence is insufficient, set answerable=false. For arithmetic, give a plain numeric `expression` "
          "using numbers from the evidence (e.g. (120-100)/100); do not compute it yourself.")


def _ask_extractive(question: str, doc_ids: list[str], k: int = 6, hint: str = "") -> dict:
    hits = _rerank(question, store.retrieve(question, doc_ids, k + 4))[:k]
    if not hits or hits[0]["relevance"] < config.MIN_EVIDENCE:
        return {"answer": NO_INFO, "grounded": False, "confidence": 0.0, "sources": _sources(hits[:2]),
                "calculation": None, "mode": "refusal"}

    ctx = "\n\n".join(f"[{h['doc_name']} | page {h['page']} | {h['kind']}]\n{h['text']}" for h in hits)
    answer, calc, mode, cited = None, None, "extractive", None

    if llm.available():
        pages, seen = [], set()
        for h in hits:  # visual evidence: tables/figures first, then best pages
            key = (h["doc_id"], h["page"])
            if key not in seen and len(pages) < 3 and (h["kind"] != "text" or len(pages) < 2):
                seen.add(key); pages.append(key)
        imgs = [b for b in (store.page_image(d, p) for d, p in pages) if b]
        prompt = (f"Evidence excerpts:\n{ctx}\n\nQuestion: {question}\n\n"
                  'Reply as JSON: {"answerable": bool, "answer": str, "expression": str|null, '
                  '"pages": [int, ...], "visual_evidence": str|null}')
        data = llm.chat_json(prompt, (SYSTEM + " " + hint).strip(), imgs, max_tokens=900)
        if data:
            if data.get("answerable") is False:
                return {"answer": NO_INFO, "grounded": False, "confidence": 0.0, "sources": _sources(hits[:2]),
                        "calculation": None, "mode": "vlm"}
            answer = str(data.get("answer", "")).strip()
            mode = "vlm" if imgs else "llm"
            cited = data.get("pages")
            if data.get("expression"):
                v = safe_eval(str(data["expression"]))
                if v is not None:
                    calc = {"expression": data["expression"], "result": round(v, 6)}
                    if _is_calculation(str(data["expression"])):  # a bare number is not a calculation worth showing
                        answer += f"\n\nComputed: {data['expression']} = {round(v, 4)}"
            if data.get("visual_evidence"):
                answer += f"\n\nVisual evidence: {data['visual_evidence']}"
    if not answer:
        answer = _extractive(question, hits)

    g = grounding(answer, ctx + (str(calc["result"]) if calc else ""))
    grounded = g >= 0.6
    conf = round(min(1.0, 0.5 * g + 0.5 * hits[0]["relevance"] * 2), 2)
    if not grounded and mode != "extractive":
        answer += "\n\nWarning: parts of this answer could not be verified against the document."
    srcs = _sources(hits)
    if isinstance(cited, list):
        cs = {int(p) for p in cited if str(p).isdigit()}
        srcs = [s for s in srcs if s["page"] in cs] or srcs
    return {"answer": answer, "grounded": grounded, "confidence": conf,
            "sources": srcs, "calculation": calc, "mode": mode}


REASON_SYSTEM = (
    "You are DocMind, an expert analyst who has studied the ENTIRE document(s) provided (overview, page summaries, full or "
    "relevant page text, tables, chart analyses and page images). Answer ANY question by reasoning over the whole document: "
    "connect facts across pages, interpret tables and charts, compute values, infer implications, and apply sound domain "
    "knowledge when the text does not literally state the answer. Never invent facts about the document. Always be explicit "
    "about the basis of your answer: 'stated' (directly in the document), 'inferred' (derived by reasoning from document "
    "facts), 'general_knowledge' (document is silent; you rely on outside knowledge) or 'not_in_document' (cannot be answered; "
    "say what is missing, then give the most helpful related insight). For arithmetic give a plain numeric `expression` using "
    "numbers from the evidence; do not compute it yourself.")


def _reason(question: str, doc_ids: list[str], hits: list[dict], history: list[dict] | None, hint: str = "",
            steps: bool = False, followups: bool = True) -> dict | None:
    """Whole-document reasoning. Kept lean for speed: reasoning steps and follow-ups are only generated when they will be shown."""
    from . import insights, visual
    parts, total, loaded = [], 0, {}
    for d in doc_ids:
        data = store.load(d)
        if not data:
            continue
        loaded[d] = data
        total += sum(len(store.page_text(d, i + 1)) for i in range(len(data["pages"])))
        parts.append(f"=== DOCUMENT: {data['meta']['name']} ===\n{insights.context_for(d, 3500)}")
    if not loaded:
        return None
    imgs, pages_used = [], []
    if total <= 12000:
        for d, data in loaded.items():
            for i in range(len(data["pages"])):
                parts.append(f"[{data['meta']['name']} | page {i + 1}]\n{store.page_text(d, i + 1)}")
    else:
        parts.append("=== MOST RELEVANT PAGES (full text) ===")
        seen = set()
        for h in hits:
            key = (h["doc_id"], h["page"])
            if key in seen or len(seen) >= 3:
                continue
            seen.add(key)
            parts.append(f"[{h['doc_name']} | page {h['page']}]\n{store.page_text(*key)[:2500]}")
        parts.append("=== TOP EXCERPTS (tables, charts, passages) ===")
        parts += [f"[{h['doc_name']} | page {h['page']} | {h['kind']}]\n{h['text']}" for h in hits]
    for h in hits:  # visual evidence: figure crops first, then whole pages
        if len(imgs) >= 2:
            break
        key = (h["doc_id"], h["page"], h["kind"])
        if key in pages_used:
            continue
        pages_used.append(key)
        try:
            if h["kind"] == "figure" and h["bbox"]:
                imgs.append(visual.crop_png(h["doc_id"], loaded[h["doc_id"]]["meta"]["source"], h["page"], h["bbox"]))
            elif (b := store.page_image(h["doc_id"], h["page"])):
                imgs.append(b)
        except Exception:
            pass
    hist = "".join(f"Q: {t['q'][:300]}\nA: {t['a'][:500]}\n" for t in (history or [])[-4:])
    schema = ('{' + ('"reasoning_steps": [str, ...], ' if steps else '') + '"answer": str, '
              '"basis": "stated|inferred|general_knowledge|not_in_document", "expression": str|null, "pages": [int]' +
              (', "follow_ups": [str, str, str]' if followups else '') + '}')
    prompt = ("\n\n".join(parts)[:20000] + (f"\n\nConversation so far:\n{hist}" if hist else "") +
              f"\n\nQuestion: {question}\n\nReply as JSON: {schema}")
    data = llm.chat_json(prompt, (REASON_SYSTEM + " " + hint).strip(), imgs, max_tokens=1500 if steps else 800)
    if not data or not data.get("answer"):
        return None
    answer = str(data["answer"]).strip()
    calc = None
    if data.get("expression"):
        v = safe_eval(str(data["expression"]))
        if v is not None:
            calc = {"expression": data["expression"], "result": round(v, 6)}
            if _is_calculation(str(data["expression"])):  # a bare number is not a calculation worth showing
                        answer += f"\n\nComputed: {data['expression']} = {round(v, 4)}"
    if data.get("visual_evidence"):
        answer += f"\n\nVisual evidence: {data['visual_evidence']}"
    basis = data.get("basis") if data.get("basis") in ("stated", "inferred", "general_knowledge", "not_in_document") else "inferred"
    ctx = "\n".join(parts) + (str(calc["result"]) if calc else "")
    g = grounding(answer, ctx)
    rel = hits[0]["relevance"] if hits else 0
    cap = {"stated": 1.0, "inferred": 0.8, "general_knowledge": 0.5, "not_in_document": 0.4}[basis]
    conf = round(min(cap, 0.5 * g + 0.5 * min(1, rel * 2)), 2)
    srcs = _sources(hits)
    cited = {int(p) for p in data.get("pages") or [] if str(p).isdigit()}
    if cited:
        srcs = [s for s in srcs if s["page"] in cited] or srcs
    grounded = basis == "inferred" or (basis == "stated" and g >= 0.5)
    return {"answer": answer, "basis": basis, "grounded": grounded, "confidence": conf,
            "reasoning": llm.as_list(data.get("reasoning_steps"), 8), "sources": srcs, "calculation": calc,
            "follow_ups": llm.as_list(data.get("follow_ups"), 3), "mode": "vlm" if imgs else "llm"}


def ask(question: str, doc_ids: list[str], k: int = 6, history: list[dict] | None = None, hint: str = "",
        steps: bool = False, followups: bool = True) -> dict:
    if llm.available():
        hits = _rerank(question, store.retrieve(question, doc_ids, k + 4))[:k] if doc_ids else []
        res = _reason(question, doc_ids, hits, history, hint, steps, followups)
        if res:
            return res
    res = _ask_extractive(question, doc_ids, k, hint)
    res.setdefault("basis", "stated" if res.get("grounded") else "not_in_document")
    res.setdefault("reasoning", [])
    res.setdefault("follow_ups", [])
    return res


def _sources(hits: list[dict]) -> list[dict]:
    out, seen = [], set()
    for h in hits:
        key = (h["doc_id"], h["page"])
        if key in seen or (out and h.get("relevance", 1) < 0.05):
            continue
        seen.add(key)
        out.append({"doc_id": h["doc_id"], "doc_name": h["doc_name"], "page": h["page"], "kind": h["kind"],
                    "snippet": h["text"][:300], "score": round(h.get("relevance", h["score"]), 3),
                    "bbox": h["bbox"]})
    return out


def search(query: str, doc_ids: list[str], k: int = 12) -> list[dict]:
    """Semantic + keyword search over the given documents; one result per matching passage, best first."""
    hits = _rerank(query, store.retrieve(query, doc_ids, k * 2))
    qk = set(embeddings.keywords(query))
    out = []
    for h in hits:
        if h["relevance"] < 0.08 and h["overlap"] == 0:
            continue
        out.append({"doc_id": h["doc_id"], "doc_name": h["doc_name"], "page": h["page"], "kind": h["kind"], "section": h["section"],
                    "snippet": h["text"][:420], "relevance": round(min(1.0, h["relevance"] * 1.6), 3), "bbox": h["bbox"],
                    "terms": sorted(qk & set(embeddings.keywords(h["text"])))})
    return out[:k]
