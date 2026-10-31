"""Evidence: where a piece of text really sits on a page, so the UI can highlight it.

Boxes are never estimated. They come from two real sources:
  * the PDF's own text layer (word boxes from PyMuPDF), or
  * the lines RapidOCR detected on a scanned page (boxes saved while indexing, computed once on demand for older documents).
A quote is matched to a run of consecutive words/lines on the page; when no run matches well enough, nothing is returned and the
caller shows no highlight. Table and figure regions use the layout boxes the parser measured.

Boxes are [x0, y0, x1, y1] in PDF points: the same coordinate space as the page size the viewer receives.
"""
import json
import re
import threading
from collections import Counter, OrderedDict, defaultdict
from datetime import date

import pymupdf as fitz

from . import embeddings, ocr, store

MIN_QUOTE_RECALL = 0.8  # share of a quote's words that must be found in one run of words
MIN_SENTENCE_RECALL = 0.7  # for matching an answer sentence to the passage it was written from (stopwords ignored)
_units_cache: OrderedDict = OrderedDict()
_units_lock = threading.Lock()
UNITS_CACHE = 96


def norm(token: str) -> str:
    """Comparable form of a word: lower-case, punctuation and thousands separators dropped, numbers canonical ("110.00" == "110")."""
    t = re.sub(r"(?<=\d),(?=\d{3}\b)", "", token.lower())
    t = re.sub(r"[^\w.]", "", t).strip(".")
    if re.fullmatch(r"-?\d+(\.\d+)?", t) and len(t) < 16:
        t = repr(float(t))
        t = t[:-2] if t.endswith(".0") else t
    return t


def tokens(text: str) -> list[str]:
    """Words of a text. OCR often drops the space after a colon ("No:INV-2041"), so colons and semicolons separate words too."""
    return [t for t in (norm(w) for w in re.split(r"[\s:;|]+", text)) if t]


def _content(text: str) -> list[str]:
    return [t for t in tokens(text) if t not in embeddings.STOP and (len(t) > 1 or t.isdigit())]


# ---------------------------------------------------------------- page units

def _text_units(path, page: int) -> list[tuple]:
    d = fitz.open(path)
    try:
        words = d[page - 1].get_text("words")
    finally:
        d.close()
    return [(t, [w[0], w[1], w[2], w[3]], (w[5], w[6])) for w in words for t in tokens(w[4])]


def _ocr_segments(doc_id: str, page: int, width: float) -> list[dict]:
    f = store._dir(doc_id) / "pages" / f"{page}.ocr.json"
    try:
        return json.loads(f.read_text())
    except (OSError, ValueError):
        pass
    png = store.page_image(doc_id, page)
    res = ocr.rapid(png) if png else None
    if res is None:
        return []
    from PIL import Image
    import io
    k = width / Image.open(io.BytesIO(png)).width
    segs = [{"text": t, "box": [round(v * k, 1) for v in b]} for t, b in res[2]]
    try:
        f.write_text(json.dumps(segs))
    except OSError:
        pass
    return segs


def units(doc_id: str, page: int) -> tuple[list[tuple], str]:
    """The page's words as (token, box, line id), and where they came from ("text" layer or "ocr")."""
    key = (doc_id, page)
    with _units_lock:
        if key in _units_cache:
            _units_cache.move_to_end(key)
            return _units_cache[key]
    data = store.load(doc_id)
    if not data or not 1 <= page <= len(data["pages"]):
        return [], "none"
    pg = data["pages"][page - 1]
    path = store._dir(doc_id) / data["meta"]["source"]
    out = (_text_units(path, page), "text") if pg.get("method") == "text" else (None, "ocr")
    if out[0] is None:
        us = []
        for n, seg in enumerate(_ocr_segments(doc_id, page, pg["width"])):
            us += [(t, seg["box"], ("o", n)) for t in tokens(seg["text"])]
        out = (us, "ocr")
    with _units_lock:
        _units_cache[key] = out
        while len(_units_cache) > UNITS_CACHE:
            _units_cache.popitem(last=False)
    return out


# ---------------------------------------------------------------- matching

def _best_run(us: list[tuple], want: list[str], min_recall: float, near: list[str] | None = None, loose: bool = False):
    """The run of consecutive words that contains the most of `want`. Returns (recall, first, last) or None."""
    n, m = len(us), len(want)
    if not n or not m:
        return None
    need = Counter(want)
    at = defaultdict(list)
    for i, u in enumerate(us):
        if u[0] in need:
            at[u[0]].append(i)
    # a quote tolerates a few interleaved words (footnote marks, line numbers); a paraphrase made of content words only needs more room
    window = 2 * m + 4 if loose else m + max(3, m // 3)
    near_set = set(near or ())
    best = None
    for i in sorted({i for v in at.values() for i in v}):
        seen, hit, last = Counter(), 0, i
        for k in range(i, min(n, i + window)):
            t = us[k][0]
            if need.get(t, 0) > seen[t]:
                seen[t] += 1
                hit += 1
                last = k
        recall = hit / m
        if recall < min_recall:
            continue
        context = sum(1 for u in us[max(0, i - 8):i] if u[0] in near_set) if near_set else 0
        score = (round(recall, 3), context, -(last - i))
        if best is None or score > best[0]:
            best = (score, recall, i, last)
    return None if best is None else (best[1], best[2], best[3])


def _boxes(us: list[tuple], first: int, last: int, source: str) -> list[list[float]]:
    if source == "ocr":  # one box per detected line
        seen, out = set(), []
        for u in us[first:last + 1]:
            if u[2] not in seen:
                seen.add(u[2])
                out.append(u[1])
        return [[round(v, 1) for v in b] for b in out]
    lines: dict = {}
    for u in us[first:last + 1]:  # one box per text line: the union of the matched words on it
        b = lines.setdefault(u[2], list(u[1]))
        b[0], b[1], b[2], b[3] = min(b[0], u[1][0]), min(b[1], u[1][1]), max(b[2], u[1][2]), max(b[3], u[1][3])
    return [[round(v, 1) for v in b] for b in lines.values()]


def locate(doc_id: str, page: int, quote: str, near: list[str] | None = None) -> dict | None:
    """Where `quote` is on the page: {"page", "boxes", "method", "recall", "text"}; None when it isn't there (nothing is guessed)."""
    want = tokens(quote)
    if not want:
        return None
    us, source = units(doc_id, page)
    return _match(us, source, page, want, 1.0 if len(want) <= 3 else MIN_QUOTE_RECALL, near)


def _match(us, source, page, want, min_recall, near=None, loose=False) -> dict | None:
    run = _best_run(us, want, min_recall, near, loose)
    if not run:
        return None
    recall, a, b = run
    return {"page": page, "boxes": _boxes(us, a, b, source), "method": source, "recall": round(recall, 2),
            "text": " ".join(u[0] for u in us[a:b + 1])}


def for_query(hit: dict, query: str) -> list[list[float]]:
    """Boxes for a search result: the words of the page where the query's terms cluster, or the table / chart the hit is."""
    want = _content(query)
    if want:
        us, source = units(hit["doc_id"], hit["page"])
        m = _match(us, source, hit["page"], want, 0.5 if len(want) > 1 else 1.0, loose=True)
        if m:
            return m["boxes"]
    return [[round(v, 1) for v in hit["bbox"]]] if hit["kind"] in ("table", "figure") and hit.get("bbox") else []


def locate_line(doc_id: str, page: int, line: str) -> list[list[float]]:
    """Boxes of one printed line, or [] when it can't be pinned down (one-word lines would match anywhere)."""
    if len(tokens(line)) < 2:
        return []
    m = locate(doc_id, page, line)
    return m["boxes"] if m else []


def locate_in_pages(doc_id: str, pages: list[int], quote: str, near: list[str] | None = None) -> dict | None:
    """First page (in the given order) where the quote is found."""
    for p in pages:
        m = locate(doc_id, p, quote, near)
        if m:
            return m
    return None


def locate_value(doc_id: str, value, pages: list[int], near: list[str] | None = None) -> dict | None:
    """Where an extracted value (text, number or ISO date) is printed. Dates are matched in the other formats they are written in."""
    if value is None or isinstance(value, (bool, dict, list)) or str(value).strip() == "":
        return None
    for q in value_forms(value):
        m = locate_in_pages(doc_id, pages, q, near)
        if m:
            return m
    return None


def value_forms(value) -> list[str]:
    s = f"{value:.10g}" if isinstance(value, float) else str(value).strip()
    m = re.fullmatch(r"(\d{4})-(\d{2})-(\d{2})", s)
    if not m:
        return [s]
    try:
        d = date(int(m[1]), int(m[2]), int(m[3]))
    except ValueError:
        return [s]
    mon, abb = d.strftime("%B"), d.strftime("%b")
    return [s, f"{mon} {d.day}, {d.year}", f"{d.day} {mon} {d.year}", f"{abb} {d.day}, {d.year}", f"{d.day} {abb} {d.year}",
            f"{d.day:02d}/{d.month:02d}/{d.year}", f"{d.month:02d}/{d.day:02d}/{d.year}", f"{d.day:02d}-{d.month:02d}-{d.year}"]


def for_fields(doc_id: str, data: dict, field_pages: dict, pages: list[int]) -> dict[str, dict]:
    """Where each extracted value is printed: {field: {"page", "boxes", "method"}}. Table rows are keyed "field.0", "field.1", …
    A value that can't be found on the page (re-formatted, computed or inferred) simply has no entry."""
    out = {}

    def order(key):
        fp = field_pages.get(key)
        return ([fp] if isinstance(fp, int) and fp in pages else []) + [p for p in pages if p != fp]

    def put(key, value, near, pgs):
        m = locate_value(doc_id, value, pgs, near)
        if m:
            out[key] = {"page": m["page"], "boxes": m["boxes"], "method": m["method"]}

    for k, v in data.items():
        near = tokens(k.replace("_", " "))
        if isinstance(v, (str, int, float)) and not isinstance(v, bool):
            put(k, v, near, order(k))
        elif isinstance(v, list):
            for i, row in enumerate(v[:50]):
                if isinstance(row, dict):
                    text = " ".join(str(x) for x in row.values() if isinstance(x, (str, int, float)) and not isinstance(x, bool) and str(x).strip())
                    if text:
                        put(f"{k}.{i}", text, near, order(k))
    return out


# ---------------------------------------------------------------- attributing generated text to its source

def sentences(text: str) -> list[str]:
    parts = re.split(r"(?<=[.!?])\s+|\n+", re.sub(r"[*_#`>|]", " ", text))
    return [p.strip() for p in parts if len(_content(p)) >= 3]


def attribute(text: str, pages: list[tuple[str, int]], min_recall: float = MIN_SENTENCE_RECALL, limit: int = 6) -> list[dict]:
    """For each sentence of generated text, the passage on the candidate pages it was written from: the run of words holding at
    least `min_recall` of the sentence's content words. Sentences with no such passage get no evidence."""
    pages = list(dict.fromkeys(pages))
    cache = {p: units(*p) for p in pages}
    out = []
    for s in sentences(text):
        want = _content(s)
        best = None
        for doc_id, page in pages:
            us, source = cache[(doc_id, page)]
            m = _match(us, source, page, want, min_recall, loose=True)
            if m and (best is None or m["recall"] > best[1]["recall"]):
                best = (doc_id, m)
        if best:
            out.append({**best[1], "doc_id": best[0], "sentence": s})
        if len(out) >= limit:
            break
    return out


_FIGURE = re.compile(r"[$€£₹]?\d[\d,]*(?:\.\d+)?(?:\s?(?:million|billion|trillion|thousand|%|percent)\b|%)?", re.I)


def figures(text: str, pages: list[tuple[str, int]], limit: int = 6) -> list[dict]:
    """Numbers quoted in generated text ("$120 million", "14 sites", "23.7%") found printed in the document, with their boxes. A summary
    may paraphrase every sentence yet still state figures that can be checked; a figure that isn't printed anywhere gets no evidence."""
    pages, out, seen = list(dict.fromkeys(pages)), [], set()
    for s in re.split(r"(?<=[.!?])\s+|\n+", text):
        for m in _FIGURE.finditer(s):
            phrase = m.group(0).strip().rstrip(",.")
            digits = re.sub(r"[^\d.]", "", phrase)
            if not digits or phrase in seen or (re.fullmatch(r"(19|20)\d\d", digits) and phrase == digits) or (len(digits) < 2 and not re.search(r"[a-z%]", phrase, re.I)):
                continue  # years and single digits say too little
            seen.add(phrase)
            for doc_id, page in pages:
                hit = locate(doc_id, page, phrase)
                if hit:
                    out.append({**hit, "doc_id": doc_id, "sentence": s.strip(), "phrase": phrase})
                    break
            if len(out) >= limit:
                return out
    return out


def merge(matches: list[dict]) -> dict[tuple[str, int], list[list[float]]]:
    """Matches grouped by (document, page) with their boxes de-duplicated."""
    out: dict = {}
    for m in matches:
        bs = out.setdefault((m["doc_id"], m["page"]), [])
        bs += [b for b in m["boxes"] if b not in bs]
    return out


# ---------------------------------------------------------------- sources for answers

def build_sources(hits: list[dict], answer: str, quotes: list, cited: list | None = None, side: dict | None = None) -> list[dict]:
    """The citations of an answer, each with the boxes that show the supporting text.

    hits    retrieved chunks (the passages the model was given)
    quotes  what the model said it relied on: [{"doc": name or "A"/"B", "page": n, "quote": text}, ...]; only those found on the page count
    cited   page numbers the model named
    side    {doc_id: "A"|"B"} for comparisons
    A page whose supporting text can't be found keeps its citation but has no boxes, so the viewer shows the page without a highlight.
    """
    names = {h["doc_id"]: h["doc_name"] for h in hits}
    by_name = {v.lower(): k for k, v in names.items()}
    pages = list(dict.fromkeys((h["doc_id"], h["page"]) for h in hits))
    found, basis = [], {}
    for q in quotes if isinstance(quotes, list) else []:
        if not isinstance(q, dict) or not str(q.get("quote", "")).strip():
            continue
        try:
            page = int(q.get("page"))
        except (TypeError, ValueError):
            page = None
        label = str(q.get("doc", "")).strip().lower()
        doc = by_name.get(label) or next((d for d, s in (side or {}).items() if s.lower() == label), None)  # a comparison names "A" / "B"
        cand = [p for p in pages if (doc is None or p[0] == doc) and (page is None or p[1] == page)]
        if not cand and doc in names and page:
            cand = [(doc, page)]  # a page the model read that retrieval didn't rank
        for d, p in cand:
            m = locate(d, p, str(q["quote"]))
            if m:
                found.append({**m, "doc_id": d, "sentence": str(q["quote"]).strip()})
                basis[(d, p)] = "quote"
                break
    if not found:  # the model quoted nothing usable: find the passages its sentences were written from
        found = attribute(answer, pages)
        basis = {(m["doc_id"], m["page"]): "match" for m in found}
    boxes = merge(found)
    said = {}  # the words that were highlighted on each page, as written by the model or taken from the answer
    for m in found:
        said.setdefault((m["doc_id"], m["page"]), m["sentence"])
    cited_pages = {int(p) for p in (cited or []) if str(p).isdigit()}

    def entry(h: dict, bx: list, how: str | None) -> dict:
        return {"doc_id": h["doc_id"], "doc_name": h["doc_name"], "page": h["page"], "kind": h["kind"], "snippet": h["text"][:300],
                "score": round(h.get("relevance", h.get("score", 0)), 3), "boxes": bx, "locate": how,
                "quote": said.get((h["doc_id"], h["page"])),
                **({"side": side[h["doc_id"]]} if side and h["doc_id"] in side else {})}

    out, seen = [], set()
    for h in hits:
        key = (h["doc_id"], h["page"])
        if key in seen or (cited_pages and key[1] not in cited_pages and key not in boxes):
            continue
        seen.add(key)
        bx, how = boxes.get(key, []), basis.get(key)
        if not bx and h["kind"] in ("table", "figure") and h.get("bbox") and (not cited_pages or key[1] in cited_pages):
            bx, how = [[round(v, 1) for v in h["bbox"]]], "layout"  # the table / chart the model was shown
        out.append(entry(h, bx, how))
    for m in found:  # a verified quote on a page retrieval didn't rank
        key = (m["doc_id"], m["page"])
        if key not in seen:
            seen.add(key)
            out.append(entry({"doc_id": m["doc_id"], "doc_name": names.get(m["doc_id"], ""), "page": m["page"], "kind": "text", "text": m["text"]}, boxes[key], basis[key]))
    return out or [entry(h, [], None) for h in hits[:1]]
