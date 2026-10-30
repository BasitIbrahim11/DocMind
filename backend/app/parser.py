"""Layout-aware document parsing with PyMuPDF (+ OCR for scanned pages)."""
import statistics
import uuid
from pathlib import Path

import pymupdf as fitz  # PyMuPDF

from . import config, ocr

CAPTION_PREFIX = ("figure", "fig.", "fig ", "chart", "graph", "exhibit", "image")


def _md_table(rows: list[list]) -> str:
    rows = [[(c or "").replace("\n", " ").strip() for c in r] for r in rows if r]
    if not rows:
        return ""
    w = max(len(r) for r in rows)
    rows = [r + [""] * (w - len(r)) for r in rows]
    out = ["| " + " | ".join(rows[0]) + " |", "|" + "---|" * w]
    out += ["| " + " | ".join(r) + " |" for r in rows[1:]]
    return "\n".join(out)


def _inside(b, t) -> bool:
    cx, cy = (b[0] + b[2]) / 2, (b[1] + b[3]) / 2
    return t[0] <= cx <= t[2] and t[1] <= cy <= t[3]


def parse_page(page: fitz.Page) -> tuple[list[dict], dict]:
    """Returns (elements, stats). Element: {kind, text, bbox}."""
    els: list[dict] = []
    tables = []
    try:
        for t in page.find_tables().tables:
            md = _md_table(t.extract())
            if md and len(t.extract()) > 1:
                tables.append(t.bbox)
                els.append({"kind": "table", "text": md, "bbox": list(t.bbox)})
    except Exception:
        pass

    blocks = []
    sizes = []
    for b in page.get_text("dict")["blocks"]:
        if b["type"] != 0:
            continue
        if any(_inside(b["bbox"], t) for t in tables):
            continue
        spans = [s for l in b["lines"] for s in l["spans"] if s["text"].strip()]
        if not spans:
            continue
        text = "\n".join(" ".join(s["text"] for s in l["spans"]).strip() for l in b["lines"]).strip()
        size = statistics.mean(s["size"] for s in spans)
        bold = all(s["flags"] & 16 for s in spans)
        sizes += [s["size"] for s in spans for _ in s["text"]]
        blocks.append((b["bbox"], text, size, bold))

    body = statistics.median(sizes) if sizes else 10
    for bbox, text, size, bold in blocks:
        short = len(text) < 120 and "\n" not in text.strip()
        is_head = short and (size >= body * 1.15 or (bold and size >= body * 0.98 and not text.endswith(".")))
        kind = "heading" if is_head else ("caption" if text.lower().startswith(CAPTION_PREFIX) else "paragraph")
        els.append({"kind": kind, "text": text, "bbox": list(bbox)})

    figs = []  # (bbox, is_vector)
    try:
        for im in page.get_image_info():
            r = fitz.Rect(im["bbox"])
            if r.width > 60 and r.height > 60:
                figs.append((list(r), False))
    except Exception:
        pass
    for ch in _vector_charts(page, tables):
        if not any(fitz.Rect(ch).intersect(fitz.Rect(f)).get_area() > 0.5 * min(fitz.Rect(ch).get_area(), fitz.Rect(f).get_area())
                   for f, _ in figs):
            figs.append((ch, True))
    captions = [e for e in els if e["kind"] == "caption"]
    for f, vec in figs:
        inner = [e for e in els if vec and e["kind"] in ("paragraph", "heading") and _inside(e["bbox"], f)]
        for e in inner:
            els.remove(e)
        labels = " ".join(e["text"].replace("\n", " ") for e in inner)
        cap = min(captions, key=lambda c: abs(c["bbox"][1] - f[3]), default=None)
        text = cap["text"] if cap else ""
        if labels:
            text = (text + "\n" if text else "") + "Chart labels: " + labels[:600]
        els.append({"kind": "figure", "text": text, "bbox": f, "vector": vec})

    els.sort(key=lambda e: (round(e["bbox"][1] / 4), e["bbox"][0]))
    return els, {"figures": len(figs), "tables": len(tables)}


def _vector_charts(page, tables) -> list[list[float]]:
    """Detect charts drawn with vector graphics by clustering nearby drawing primitives."""
    try:
        drawings = page.get_drawings()
    except Exception:
        return []
    area = page.rect.get_area()
    groups = []
    for d in drawings:
        r = fitz.Rect(d["rect"])
        if (r.width < 0.5 and r.height < 0.5) or r.width * r.height > 0.5 * area:
            continue
        if any(_inside(list(r), t) for t in tables):
            continue
        near = fitz.Rect(r.x0 - 12, r.y0 - 12, r.x1 + 12, r.y1 + 12)
        box, n = fitz.Rect(r), 1
        for g in [g for g in groups if g["box"].intersects(near)]:
            box.include_rect(g["box"])
            n += g["n"]
            groups.remove(g)
        groups.append({"box": box, "n": n})
    return [list(g["box"]) for g in groups
            if g["n"] >= 5 and g["box"].width > 90 and g["box"].height > 60 and g["box"].get_area() < 0.8 * area]


def render_png(page: fitz.Page) -> bytes:
    return page.get_pixmap(dpi=config.RENDER_DPI).tobytes("png")


def build_chunks(doc_id: str, pages: list[dict], max_chars: int = 900) -> list[dict]:
    chunks, section, buf, buf_page = [], "", [], 0

    def flush():
        nonlocal buf
        if buf:
            chunks.append({"id": uuid.uuid4().hex[:10], "doc_id": doc_id, "page": buf_page,
                           "section": section, "kind": "text", "text": "\n".join(buf), "bbox": None})
            buf = []

    for p in pages:
        flush()  # a chunk never spans pages, so its citation points at the page its text is on
        fi = 0
        for e in p["elements"]:
            if e["kind"] == "heading":
                flush(); section = e["text"]; buf_page = p["page"]
                buf.append(e["text"])
            elif e["kind"] in ("table", "figure"):
                flush()
                txt = e["text"] or f"[Figure/chart on page {p['page']}]"
                chunks.append({"id": uuid.uuid4().hex[:10], "doc_id": doc_id, "page": p["page"],
                               "section": section, "kind": e["kind"], "text": txt, "bbox": e["bbox"],
                               "fig_idx": fi if e["kind"] == "figure" else None})
                if e["kind"] == "figure":
                    fi += 1
            else:
                if not buf:
                    buf_page = p["page"]
                if sum(map(len, buf)) + len(e["text"]) > max_chars:
                    flush(); buf_page = p["page"]
                buf.append(e["text"])
    flush()
    return chunks


def parse_document(path: Path, doc_id: str, pages_dir: Path, progress=None) -> dict:
    d = fitz.open(path)
    pages = []
    pages_dir.mkdir(parents=True, exist_ok=True)
    for i, page in enumerate(d):
        els, stats = parse_page(page)
        png = render_png(page)
        (pages_dir / f"{i + 1}.png").write_bytes(png)
        text_len = sum(len(e["text"]) for e in els if e["kind"] in ("paragraph", "heading"))
        method = "text"
        if text_len < 40:  # scanned / image-only page
            txt, method = ocr.ocr_image(png)
            if txt:
                els = [e for e in els if e["kind"] != "paragraph"]
                els.append({"kind": "paragraph", "text": txt, "bbox": [0, 0, page.rect.width, page.rect.height]})
        pages.append({"page": i + 1, "elements": els, "method": method, **stats,
                      "width": page.rect.width, "height": page.rect.height})
        if progress:
            progress(i + 1, len(d))
    n = len(d)
    d.close()
    return {"pages": pages, "num_pages": n}
