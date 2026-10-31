"""Evidence: where a piece of text really sits on a page, so the UI can highlight it.

Boxes are never estimated. They come from two real sources:
  * the PDF's own text layer (word boxes from PyMuPDF), or
  * the words RapidOCR read on a scanned page (word boxes from the recogniser's own character positions, saved while indexing and
    computed once on demand for documents indexed earlier).
A quote is matched to a run of consecutive words on the page and only the words that matched are marked, one box per printed line;
when no run matches well enough, nothing is returned and the caller shows no highlight. Table and figure regions use the layout boxes the parser measured.

Boxes are [x0, y0, x1, y1] in PDF points: the same coordinate space as the page size the viewer receives.
"""
import difflib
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
        pg = d[page - 1]
        turn = pg.rotation_matrix  # words are measured on the unrotated page; the viewer shows the page as rotated
        words = [(tuple(fitz.Rect(w[:4]) * turn), w[4], w[5], w[6]) for w in pg.get_text("words")]
    finally:
        d.close()
    return [(t, list(b), (blk, ln)) for b, text, blk, ln in words for t in tokens(text)]


def _ocr_segments(doc_id: str, page: int, width: float) -> list[dict]:
    f = store._dir(doc_id) / "pages" / f"{page}.ocr.json"
    lines = ocr.load_page(f)  # None: not saved yet, or saved in an older format (read again below)
    if lines is not None:
        return lines
    png = store.page_image(doc_id, page)
    res = ocr.rapid(png) if png else None
    if res is None:
        return []
    from PIL import Image
    import io
    try:
        return ocr.save_page(f, res[2], width / Image.open(io.BytesIO(png)).width)
    except OSError:
        return []


def _ocr_units(segs: list[dict]) -> list[tuple]:
    """Words of the OCR lines as (token, box, line id, glue). `glue` keeps what is needed to split a long word whose spaces the recogniser
    dropped ("andPortugal.Thechief…"): the word, the x-extent of each of its characters and its top and bottom."""
    us = []
    for n, seg in enumerate(segs):
        words, cx, pos = seg.get("words"), seg.get("cx"), 0
        if not words:  # a line the recogniser could not take apart: its own box stands for every word
            us += [(t, seg["box"], ("o", n), None) for t in tokens(seg["text"])]
            continue
        for w in words:
            at = seg["text"].find(w["t"], pos)
            pos = at + len(w["t"]) if at >= 0 else pos
            glue = (w["t"], cx[at:at + len(w["t"])], w["box"][1], w["box"][3]) if at >= 0 and cx and len(w["t"]) >= GLUED else None
            us += [(t, w["box"], ("o", n), glue) for t in tokens(w["t"])]
    return us


OCR_PAD = 0.12  # horizontal margin of OCR highlights, as a share of line height
GLUED = 12  # an OCR word this long may be several words run together


def _unglue(u: tuple, need: set[str]) -> list[tuple] | None:
    """Splits a long OCR word where it contains words that are being looked for, using the measured extents of its characters. Only
    words the search wants are cut out; the rest stay as filler, and a word that is mostly not wanted is left alone."""
    word, cx, y0, y1 = u[3]
    keep = [i for i, ch in enumerate(word.lower())
            if ch.isalnum() or (ch == "." and 0 < i < len(word) - 1 and word[i - 1].isdigit() and word[i + 1].isdigit())]
    s = "".join(word[i].lower() for i in keep)
    wanted = sorted((t for t in need if len(t) >= 3 or (t.isdigit() and len(t) >= 2)), key=len, reverse=True)
    if not wanted or len(cx) < len(word):
        return None
    found = []
    for m in re.finditer("|".join(re.escape(t) for t in wanted), s):
        numeric = m.group().replace(".", "").isdigit()
        if numeric and ((m.start() and (s[m.start() - 1].isdigit() or s[m.start() - 1] == ".")) or (m.end() < len(s) and s[m.end()].isdigit())):
            continue  # "12" inside "2012" is not the number 12
        found.append(m)
    if not found or sum(m.end() - m.start() for m in found) < 0.5 * len(s):
        return None
    out, at = [], 0

    def part(a: int, b: int, tok: str):
        box = [cx[keep[a]][0], y0, cx[keep[b - 1]][1], y1]
        out.append((tok, box, u[2], None))

    for m in found:
        if m.start() > at:
            part(at, m.start(), s[at:m.start()])
        part(m.start(), m.end(), m.group())
        at = m.end()
    if at < len(s):
        part(at, len(s), s[at:])
    return out


def _ocr_prepare(us: list[tuple], want: list[str]) -> list[tuple]:
    """OCR words made comparable to what is being looked for: run-together words split at the wanted words, and a one-character
    misreading in a long word ("Sevile") read as the word wanted. Boxes are never changed, only which words they are credited to."""
    need = set(want)
    letters = [w for w in need if len(w) >= 6 and not any(c.isdigit() for c in w)]
    out = []
    for u in us:
        t = u[0]
        if t not in need:
            if u[3] and len(t) >= GLUED:
                parts = _unglue(u, need)
                if parts:
                    out += parts
                    continue
            if len(t) >= 6 and letters and not any(c.isdigit() for c in t):
                close = difflib.get_close_matches(t, letters, n=1, cutoff=0.86)
                if close:
                    out.append((close[0], u[1], u[2], None))
                    continue
        out.append((t, u[1], u[2], None))
    return out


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
        out = (_ocr_units(_ocr_segments(doc_id, page, pg["width"])), "ocr")
    with _units_lock:
        _units_cache[key] = out
        while len(_units_cache) > UNITS_CACHE:
            _units_cache.popitem(last=False)
    return out


# ---------------------------------------------------------------- matching

GAP = 3  # unmatched words tolerated inside a highlighted passage (footnote marks, a dropped article)
LOOSE_GAP = 8  # a paraphrase leaves more words unmatched between the ones it kept


def _best_run(us: list[tuple], want: list[str], min_recall: float, near: list[str] | None = None, loose: bool = False):
    """The run of consecutive words that contains the most of `want`. Returns (recall, matched word indexes) or None.
    Numbers are what distinguish one passage from a similar one ("net revenue" appears on every page): a run that lacks a number which
    the page does print elsewhere is a different passage, so it never counts."""
    n, m = len(us), len(want)
    if not n or not m:
        return None
    need = Counter(want)
    at = defaultdict(list)
    for i, u in enumerate(us):
        if u[0] in need:
            at[u[0]].append(i)
    numbers = {t for t in at if any(c.isdigit() for c in t)}
    # a quote tolerates a few interleaved words (footnote marks, line numbers); a paraphrase made of content words only needs more room
    window = 2 * m + 4 if loose else m + max(3, m // 3)
    near_set = set(near or ())
    best = None
    for i in sorted({i for v in at.values() for i in v}):
        seen, hits = Counter(), []
        for k in range(i, min(n, i + window)):
            t = us[k][0]
            if need.get(t, 0) > seen[t]:
                seen[t] += 1
                hits.append(k)
        recall = len(hits) / m
        if recall < min_recall or not numbers <= {us[k][0] for k in hits}:
            continue
        context = sum(1 for u in us[max(0, i - 8):i] if u[0] in near_set) if near_set else 0
        score = (round(recall, 3), context, -(hits[-1] - i))
        if best is None or score > best[0]:
            best = (score, recall, hits)
    return None if best is None else (best[1], best[2])


def _passages(us: list[tuple], hits: list[int], gap: int) -> list[tuple[int, int]]:
    """The matched words as passages (first, last): words closer than `gap` unmatched words belong together, and a passage never
    starts or ends on a function word ("the", "of") or consists of nothing else."""
    groups, cur = [], [hits[0]]
    for k in hits[1:]:
        if k - cur[-1] - 1 <= gap:
            cur.append(k)
        else:
            groups.append(cur)
            cur = [k]
    groups.append(cur)
    out = []
    for g in groups:
        while len(g) > 1 and us[g[0]][0] in embeddings.STOP:
            g = g[1:]
        while len(g) > 1 and us[g[-1]][0] in embeddings.STOP:
            g = g[:-1]
        if any(us[k][0] not in embeddings.STOP for k in g):
            out.append((g[0], g[-1]))
    return out


def _boxes(us: list[tuple], passages: list[tuple[int, int]], pad: float = 0.0) -> list[list[float]]:
    """One box per printed line of each passage: the union of that line's words in it, widened by `pad` × the line's height at both
    ends (the recogniser's character extents are tight, and a highlight that clips the last letter reads as wrong)."""
    out = []
    for first, last in passages:
        lines: dict = {}
        for u in us[first:last + 1]:
            b = lines.setdefault(u[2], list(u[1]))
            b[0], b[1], b[2], b[3] = min(b[0], u[1][0]), min(b[1], u[1][1]), max(b[2], u[1][2]), max(b[3], u[1][3])
        for b in lines.values():
            p = pad * (b[3] - b[1])
            out.append([round(b[0] - p, 1), round(b[1], 1), round(b[2] + p, 1), round(b[3], 1)])
    return out


def locate(doc_id: str, page: int, quote: str, near: list[str] | None = None) -> dict | None:
    """Where `quote` is on the page: {"page", "boxes", "method", "recall", "text"}; None when it isn't there (nothing is guessed)."""
    want = tokens(quote)
    if not want:
        return None
    us, source = units(doc_id, page)
    return _match(us, source, page, want, 1.0 if len(want) <= 3 else MIN_QUOTE_RECALL, near)


def _match(us, source, page, want, min_recall, near=None, loose=False) -> dict | None:
    if source == "ocr":
        us = _ocr_prepare(us, want)
    run = _best_run(us, want, min_recall, near, loose)
    passages = _passages(us, run[1], LOOSE_GAP if loose else GAP) if run else []
    if not passages:
        return None
    return {"page": page, "boxes": _boxes(us, passages, OCR_PAD if source == "ocr" else 0.0), "method": source, "recall": round(run[0], 2),
            "text": " … ".join(" ".join(u[0] for u in us[a:b + 1]) for a, b in passages)}


def _region(hit: dict) -> list[float] | None:
    """The measured table / chart box of a hit, unless it is (nearly) the whole page: a scanned page is one big "figure", and marking it
    would highlight the entire page instead of the evidence."""
    b = hit.get("bbox")
    data = store.load(hit["doc_id"]) if b else None
    if not b or not data:
        return None
    pg = data["pages"][hit["page"] - 1]
    if (b[2] - b[0]) * (b[3] - b[1]) >= 0.5 * pg["width"] * pg["height"]:
        return None
    return [round(v, 1) for v in b]


def for_query(hit: dict, query: str) -> list[list[float]]:
    """Boxes for a search result: the words of the page where the query's terms cluster, or the table / chart the hit is."""
    want = _content(query)
    if want:
        us, source = units(hit["doc_id"], hit["page"])
        m = _match(us, source, hit["page"], want, 0.5 if len(want) > 1 else 1.0, loose=True)
        if m:
            return m["boxes"]
    box = _region(hit) if hit["kind"] in ("table", "figure") else None
    return [box] if box else []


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
    said: dict = {}  # the words that were highlighted on each page, as written by the model or taken from the answer
    for m in found:
        said.setdefault((m["doc_id"], m["page"]), []).append(m["sentence"])
    cited_pages = {int(p) for p in (cited or []) if str(p).isdigit()}

    def entry(h: dict, bx: list, how: str | None) -> dict:
        return {"doc_id": h["doc_id"], "doc_name": h["doc_name"], "page": h["page"], "kind": h["kind"], "snippet": h["text"][:300],
                "score": round(h.get("relevance", h.get("score", 0)), 3), "boxes": bx, "locate": how,
                "quote": " … ".join(said[(h["doc_id"], h["page"])])[:600] if (h["doc_id"], h["page"]) in said else None,
                **({"side": side[h["doc_id"]]} if side and h["doc_id"] in side else {})}

    out, seen = [], set()
    for h in hits:
        key = (h["doc_id"], h["page"])
        # a retrieved page the answer didn't use is not a citation: once the answer is traced to text, only those pages (and the ones the model named) are listed
        located_doc = any(k[0] == key[0] for k in boxes)  # a comparison still lists a document whose quote couldn't be located
        if key in seen or ((cited_pages or boxes) and key not in boxes and key[1] not in cited_pages and (located_doc or not side)):
            continue
        seen.add(key)
        bx, how = boxes.get(key, []), basis.get(key)
        if not bx and h["kind"] == "figure" and (region := _region(h)):
            bx, how = [region], "layout"  # the chart the model was shown is the source region itself; a whole table or a whole scanned page is not
        out.append(entry(h, bx, how))
    for m in found:  # a verified quote on a page retrieval didn't rank
        key = (m["doc_id"], m["page"])
        if key not in seen:
            seen.add(key)
            out.append(entry({"doc_id": m["doc_id"], "doc_name": names.get(m["doc_id"], ""), "page": m["page"], "kind": "text", "text": m["text"]}, boxes[key], basis[key]))
    if boxes:  # the source that best matches the answer's opening sentence (its direct answer) comes first
        head = set(_content(next(iter(sentences(answer)), "")))
        out.sort(key=lambda s: -len(head & set(tokens(s["quote"] or ""))))
    return out or [entry(h, [], None) for h in hits[:1]]
