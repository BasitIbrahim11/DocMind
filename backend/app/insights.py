"""Document-level understanding: type, summary, key metrics, outline, analysis. Works with or without an LLM."""
import json
import re
from collections import Counter

from . import config, embeddings, llm, store

TYPES = [("invoice", r"\binvoice\b|amount due|bill to|subtotal"),
         ("financial report", r"revenue|net income|fiscal|balance sheet|ebitda|earnings"),
         ("research paper", r"\babstract\b|references|methodology|et al\.|hypothesis"),
         ("user manual", r"how to|step \d|click|select|navigate|user manual|guide|settings"),
         ("technical manual", r"installation|troubleshoot|warning:|specification|configuration"),
         ("contract", r"agreement|hereinafter|\bparty\b|clause|liability")]
METRIC = re.compile(r"([$€£₹]\s?\d[\d,]*\.?\d*\s?(?:million|billion|thousand|[kKmMbB])?\b|\b\d+(?:\.\d+)?\s?%)")


def _clean(t: str) -> str:
    t = re.sub(r"\|?\s*-{3,}\s*(\|\s*-{3,}\s*)*\|?", " ", t)
    return re.sub(r"\s+", " ", t.replace("|", " ")).strip()


def _flat(t: str, n: int) -> str:
    return _clean(t)[:n]


def _sentences(t: str) -> list[str]:
    return [s.strip() for s in re.split(r"(?<=[.!?])\s+", _clean(t)) if 30 <= len(s.strip()) <= 320]


def _outline(data) -> list[dict]:
    return [{"page": p["page"], "title": e["text"][:90]} for p in data["pages"] for e in p["elements"]
            if e["kind"] == "heading"][:80]


def _guess_type(text: str) -> str:
    t = text.lower()
    best = max((len(re.findall(p, t)), n) for n, p in TYPES)
    return best[1] if best[0] >= 3 else "document"


def _page_summary(pg: dict, text: str) -> str:
    head = next((e["text"] for e in pg["elements"] if e["kind"] == "heading"), "")
    sent = _sentences(text)
    body = sent[0] if sent else _flat(text.replace(head, "", 1), 140)
    s = (f"{head.strip()} — " if head and head not in body else "") + body
    return s[:200] or "(no text — likely an image page)"


def _suggest(topics) -> list[str]:
    q = ["Summarize this document in five bullet points"]
    if topics:
        q.append(f"Explain what the document says about {topics[0]}")
    if len(topics) > 2:
        q.append(f"How are {topics[1]} and {topics[2]} related in this document?")
    q.append("What are the most important numbers and what do they imply?")
    return q


def _heuristic(doc_id: str, data, texts: list[str]) -> dict:
    full = "\n".join(texts)
    sents = [s for t in texts for s in _sentences(t)]
    freq = Counter(w for w in embeddings.keywords(full) if len(w) > 3 and not w.isdigit())
    top = [w for w, _ in freq.most_common(40)]
    ranked = sorted(range(len(sents)), key=lambda i: -sum(freq.get(w, 0) for w in embeddings.keywords(sents[i])) /
                    (1 + len(sents[i]) / 60))[:5]
    summary = " ".join(sents[i] for i in sorted(ranked)) if sents else None
    metrics, seen = [], set()
    for pi, t in enumerate(texts):
        for s in re.split(r"(?<=[.!?\n])\s+", _clean(t)):
            for m in METRIC.findall(s):
                label = re.sub(r"\s+", " ", s.split(m)[0])[-60:].strip(" :-,(") or "Value"
                key = (label.lower(), m)
                if key not in seen and len(metrics) < 12:
                    seen.add(key)
                    metrics.append({"name": label[-40:], "value": m.strip(), "page": pi + 1})
    ents = Counter(re.findall(r"\b(?:[A-Z][a-z]+(?:\s[A-Z][a-z]+)+|[A-Z]{3,})\b", full))
    ents = [e for e, c in ents.most_common(40) if c >= 2][:10]
    nw = len(full.split())
    st = (store.get_meta(doc_id) or {}).get("stats", {})
    return {"status": "basic", "document_type": _guess_type(full[:30000]), "summary": summary, "summary_method": "extractive",
            "key_entities": ents, "key_metrics": metrics, "topics": top[:10], "outline": _outline(data),
            "page_summaries": {str(i + 1): _page_summary(data["pages"][i], t) for i, t in enumerate(texts)},
            "stats": {"words": nw, "read_minutes": max(1, round(nw / 220)), "pages": len(texts),
                      "tables": st.get("tables", 0), "figures": st.get("figures", 0)},
            "key_findings": [], "risks": [], "opportunities": [], "recommendations": [],
            "suggested_questions": _suggest(top), "reasoning": []}


def build(doc_id: str) -> dict:
    data = store.load(doc_id)
    texts = [store.page_text(doc_id, i + 1) for i in range(len(data["pages"]))]
    ov = _heuristic(doc_id, data, texts)
    _save(doc_id, ov)
    if llm.available():
        try:
            limit = min(len(texts), 60)
            for s in range(0, limit, 6):
                body = "\n\n".join(f"--- page {n + 1} ---\n{_flat(texts[n], 1400)}" for n in range(s, min(s + 6, limit)))
                res = llm.chat_json('Summarize each page in one sentence. JSON: {"pages":[{"page":int,"summary":str}]}\n\n' + body,
                                    max_tokens=900)
                for it in (res or {}).get("pages", []):
                    try:
                        ov["page_summaries"][str(int(it["page"]))] = str(it["summary"])
                    except Exception:
                        pass
            digest = "\n".join(f"p{k}: {v}" for k, v in ov["page_summaries"].items())[:9000]
            res = llm.chat_json(
                "You are a senior analyst. First reason about the document as a whole, then reply as JSON: "
                '{"reasoning": [str] (3-6 steps of how you reached your conclusions), "document_type": str, '
                '"summary": str (5-8 sentences: purpose, main findings, conclusions), "key_entities": [str], '
                '"key_metrics": [{"name": str (short clean label, e.g. Revenue 2023 or Employees), "value": str, "page": int}], "topics": [str], '
                '"key_findings": [str], "risks": [str] (issues, gaps, inconsistencies), "opportunities": [str], '
                '"recommendations": [str] (concrete actions), "suggested_questions": [str] (6 insightful questions a reader should ask)}\n\n'
                + (f"Numbers spotted by a pattern matcher (hints only, their names are unreliable): {[m['value'] for m in ov['key_metrics']]}\n\n" if ov["key_metrics"] else "") + digest,
                max_tokens=2200)
            if res:
                for k in ("document_type", "summary"):
                    if res.get(k):
                        ov[k] = str(res[k]).strip()
                for k in ("key_entities", "topics", "key_findings", "risks", "opportunities", "recommendations",
                          "suggested_questions", "reasoning"):
                    if llm.as_list(res.get(k)):
                        ov[k] = llm.as_list(res[k], 12)
                metrics = []
                for m in (res.get("key_metrics") if isinstance(res.get("key_metrics"), list) else []):
                    if isinstance(m, dict) and m.get("value") not in (None, ""):
                        pg = m.get("page")
                        metrics.append({"name": str(m.get("name") or "Value")[:80], "value": str(m["value"])[:40],
                                        "page": int(pg) if str(pg).isdigit() else 1})
                if metrics:
                    ov["key_metrics"] = metrics[:12]
                ov["status"], ov["summary_method"] = "ready", "ai"
        except Exception:
            pass
    _save(doc_id, ov)
    return ov


def _save(doc_id, ov):
    (config.DATA_DIR / doc_id / "overview.json").write_text(json.dumps(ov))


def basic(doc_id: str, refresh: bool = False) -> dict:
    """The model-free overview, for users who turned AI summaries off. Never touches the cached AI overview."""
    f = config.DATA_DIR / doc_id / "overview_basic.json"
    try:
        if not refresh:
            return json.loads(f.read_text())
    except (FileNotFoundError, ValueError):
        pass
    data = store.load(doc_id)
    texts = [store.page_text(doc_id, i + 1) for i in range(len(data["pages"]))]
    ov = _heuristic(doc_id, data, texts)
    f.write_text(json.dumps(ov))
    return ov


def get(doc_id: str, refresh: bool = False) -> dict:
    f = config.DATA_DIR / doc_id / "overview.json"
    try:
        ov = None if refresh else json.loads(f.read_text())
    except (FileNotFoundError, ValueError):
        ov = None
    if ov is None:
        ov = build(doc_id)
    return ov


def context_for(doc_id: str, max_chars: int = 6000) -> str:
    ov = get(doc_id)
    parts = [f"Type: {ov.get('document_type')}"]
    if ov.get("summary"):
        parts.append(f"Summary: {ov['summary']}")
    if ov.get("key_metrics"):
        parts.append("Key metrics: " + "; ".join(f"{m.get('name')}={m.get('value')} (p.{m.get('page')})" for m in ov["key_metrics"][:15]))
    if ov.get("outline"):
        parts.append("Outline: " + " | ".join(f"p{o['page']} {o['title']}" for o in ov["outline"][:40]))
    parts.append("Page summaries:\n" + "\n".join(f"p{k}: {v}" for k, v in ov["page_summaries"].items()))
    return "\n".join(parts)[:max_chars]
