"""Timeline: dated events found in a document. Regex finds candidate dates with their sentences; the model (when available)
turns them into titled, categorised events. Results are cached per document."""
import json
import re
from datetime import date

from . import config, llm, store
from .extract import parse_date

MONTHS = "Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?"
_PATTERNS = [  # (regex, precision)
    (re.compile(r"\b(\d{4}-\d{2}-\d{2})\b"), "day"),
    (re.compile(rf"\b((?:{MONTHS})\.? \d{{1,2}}(?:st|nd|rd|th)?,? \d{{4}})\b"), "day"),
    (re.compile(rf"\b(\d{{1,2}}(?:st|nd|rd|th)? (?:{MONTHS})\.? \d{{4}})\b"), "day"),
    (re.compile(r"\b(\d{1,2}/\d{1,2}/\d{2,4})\b"), "day"),
    (re.compile(rf"\b((?:{MONTHS})\.? \d{{4}})\b"), "month"),
    (re.compile(r"\b(?:in|since|by|during|from|until|before|after|FY|Q[1-4])\s?((?:19|20)\d{2})\b", re.I), "year"),
]
_MONTH_FMTS = ["%B %Y", "%b %Y"]


def _parse(raw: str, precision: str) -> date | None:
    raw = re.sub(r"(\d)(st|nd|rd|th)\b", r"\1", re.sub(r"\bSept\b", "Sep", raw).replace(".", "")).strip()
    if precision == "year":
        return date(int(raw), 1, 1)
    if precision == "month":
        from datetime import datetime
        for f in _MONTH_FMTS:
            try:
                return datetime.strptime(raw, f).date()
            except ValueError:
                pass
        return None
    d = parse_date(raw)
    return d if d and 1900 <= d.year <= 2100 else None


def _sentences(text: str) -> list[str]:
    return [s.strip() for s in re.split(r"(?<=[.!?])\s+|\n{2,}|\n(?=[A-Z0-9•-])", text) if s.strip()]


def candidates(doc_id: str) -> list[dict]:
    """Every date mention with its sentence, in document order (deduplicated)."""
    data = store.load(doc_id)
    out, seen = [], set()
    for pi in range(len(data["pages"])):
        for sent in _sentences(store.page_text(doc_id, pi + 1)):
            for pat, precision in _PATTERNS:
                for m in pat.finditer(sent):
                    d = _parse(m.group(1), precision)
                    key = (d, sent[:80])
                    if d and key not in seen:
                        seen.add(key)
                        out.append({"date": d.isoformat(), "precision": precision, "sentence": " ".join(sent.split())[:300], "page": pi + 1})
    return out


def _fallback(cands: list[dict]) -> list[dict]:
    return [{"date": c["date"], "precision": c["precision"], "title": c["sentence"][:110], "detail": c["sentence"], "category": "event", "page": c["page"]} for c in cands]


def build(doc_id: str) -> dict:
    cands = candidates(doc_id)[:120]
    events, method = _fallback(cands), "regex"
    if cands and llm.available():
        listing = "\n".join(f"{i}. [{c['date']}, p{c['page']}] {c['sentence']}" for i, c in enumerate(cands))
        res = llm.chat_json(
            "Below are sentences from a document that mention dates. Turn them into a clean timeline of real events. "
            "Drop mentions that are not events (page numbers, citations of old publications, formatting examples). Merge duplicates. "
            'Reply as JSON: {"events": [{"index": int (the number of the source line), "title": str (max 12 words), "detail": str (one sentence), '
            '"category": "milestone|legal|financial|deadline|meeting|other"}]}\n\n' + listing,
            "You are a careful analyst. Return only JSON.", max_tokens=2500)
        refined = []
        for e in (res or {}).get("events", []) if isinstance((res or {}).get("events"), list) else []:
            try:
                c = cands[int(e["index"])]
            except (KeyError, ValueError, IndexError, TypeError):
                continue  # the model referred to a line that doesn't exist: ignore instead of trusting it
            refined.append({"date": c["date"], "precision": c["precision"], "title": str(e.get("title") or c["sentence"])[:140],
                            "detail": str(e.get("detail") or c["sentence"])[:300], "category": str(e.get("category") or "other"), "page": c["page"]})
        if refined:
            events, method = refined, "ai"
    events.sort(key=lambda e: (e["date"], e["page"]))
    res = {"events": events, "method": method, "candidates": len(cands)}
    (config.DATA_DIR / doc_id / "timeline.json").write_text(json.dumps(res))
    return res


def get(doc_id: str, refresh: bool = False) -> dict:
    f = config.DATA_DIR / doc_id / "timeline.json"
    try:
        cached = None if refresh else json.loads(f.read_text())
    except (FileNotFoundError, ValueError):
        cached = None
    if cached and (cached["method"] == "ai" or not llm.available() or not cached["events"]):
        return cached
    return build(doc_id)


def merged(doc_ids: list[str]) -> dict:
    events = []
    names = {i: (store.get_meta(i) or {}).get("name", i) for i in doc_ids}
    methods = set()
    for i in doc_ids:
        r = get(i)
        methods.add(r["method"])
        events += [{**e, "doc_id": i, "doc_name": names[i]} for e in r["events"]]
    events.sort(key=lambda e: (e["date"], e["doc_name"], e["page"]))
    return {"events": events, "method": "ai" if methods == {"ai"} else "regex" if methods else "regex"}
