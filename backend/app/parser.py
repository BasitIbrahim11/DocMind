"""Layout-aware document parsing with PyMuPDF (+ OCR for scanned pages)."""
import concurrent.futures as cf
import multiprocessing as mp
import os
import statistics
import threading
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

    if page.rotation:  # PyMuPDF measures text and drawings on the unrotated page; every box is stored where the rotated page shows it
        for e in els:
            e["bbox"] = [round(v, 2) for v in fitz.Rect(e["bbox"]) * page.rotation_matrix]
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


# ---------------------------------------------------------------- parallel page processing
# A page's work (layout analysis, rendering, OCR) is CPU-bound and independent of every other page, so pages run in a pool
# of worker processes shared by all uploads (the pool size also bounds CPU use when several documents arrive at once).
WORKERS = int(os.getenv("DOCMIND_PARSE_WORKERS", str(max(2, min(4, (os.cpu_count() or 4) // 3)))))  # OCR stops scaling past the physical cores
PARALLEL_MIN_PAGES = 3  # below this the pool's hand-off costs more than it saves
_pool: dict = {"p": None}
_pool_lock = threading.Lock()
_open_docs: dict[str, fitz.Document] = {}  # per worker process


def _get_pool() -> cf.ProcessPoolExecutor:
    with _pool_lock:
        if _pool["p"] is None:
            _pool["p"] = cf.ProcessPoolExecutor(max_workers=WORKERS, mp_context=mp.get_context("spawn"))  # spawn: the parent holds CUDA state
        return _pool["p"]


def _reset_pool() -> None:
    with _pool_lock:
        p, _pool["p"] = _pool["p"], None
    if p is not None:
        p.shutdown(wait=False, cancel_futures=True)


def warm_pool() -> None:
    """Starts the workers ahead of the first upload (spawning and importing takes a second or two)."""
    try:
        pool = _get_pool()
        for f in [pool.submit(abs, 0) for _ in range(WORKERS)]:
            f.result(timeout=60)
    except Exception:
        _reset_pool()


def _page_job(path: str, i: int, pages_dir: str, dpi: int, ocr_mode: str) -> dict:
    """Runs in a worker: analyse page i, write its image, and run RapidOCR when the page has no text layer."""
    doc = _open_docs.get(path)
    if doc is None:
        if len(_open_docs) >= 4:
            _open_docs.pop(next(iter(_open_docs))).close()
        doc = _open_docs[path] = fitz.open(path)
    page = doc[i]
    els, stats = parse_page(page)
    pix = page.get_pixmap(dpi=dpi)
    png = pix.tobytes("png")
    Path(pages_dir, f"{i + 1}.png").write_bytes(png)
    text_len = sum(len(e["text"]) for e in els if e["kind"] in ("paragraph", "heading"))
    first = ocr.rapid(png) if text_len < 40 and ocr_mode != "vlm" else None  # scanned / image-only page
    if first is not None:  # where each recognised line sits (page points), for evidence highlighting
        k = page.rect.width / pix.width
        ocr.save_page(Path(pages_dir, f"{i + 1}.ocr.json"), first[2], k)
    return {"i": i, "elements": els, "stats": stats, "text_len": text_len, "ocr": first, "width": page.rect.width, "height": page.rect.height}


def _run_jobs(path: Path, n: int, pages_dir: Path, progress) -> list[dict]:
    args = (str(path), None, str(pages_dir), config.RENDER_DPI, config.OCR_ENGINE)
    results: dict[int, dict] = {}

    def record(r: dict) -> None:
        results[r["i"]] = r
        if progress:
            progress(len(results), n)

    if n >= PARALLEL_MIN_PAGES and WORKERS > 1:
        try:
            pool = _get_pool()
            futs = [pool.submit(_page_job, args[0], i, *args[2:]) for i in range(n)]
            for f in cf.as_completed(futs):
                record(f.result())
        except Exception as e:  # a worker died or the pool couldn't start: finish the missing pages in this process
            print(f"[parser] worker pool failed ({type(e).__name__}); finishing in-process", flush=True)
            _reset_pool()
    for i in range(n):
        if i not in results:
            record(_page_job(args[0], i, *args[2:]))
    return [results[i] for i in range(n)]


def parse_document(path: Path, doc_id: str, pages_dir: Path, progress=None, ai_progress=None) -> dict:
    """Parses every page. `progress(done, total)` reports page jobs; `ai_progress(done, total)` reports model-based text
    recognition for pages RapidOCR couldn't read confidently."""
    d = fitz.open(path)
    n = len(d)
    d.close()
    pages_dir.mkdir(parents=True, exist_ok=True)
    jobs = _run_jobs(path, n, pages_dir, progress)
    pages = []
    scanned = [r for r in jobs if r["text_len"] < 40]
    for r in jobs:
        els, method = r["elements"], "text"
        if r["text_len"] < 40:
            png = (pages_dir / f"{r['i'] + 1}.png").read_bytes()
            if ai_progress:
                ai_progress(scanned.index(r) + 1, len(scanned))
            txt, method = ocr.finish(png, r["ocr"])
            if txt:
                els = [e for e in els if e["kind"] != "paragraph"]
                els.append({"kind": "paragraph", "text": txt, "bbox": [0, 0, r["width"], r["height"]]})
        pages.append({"page": r["i"] + 1, "elements": els, "method": method, **r["stats"], "width": r["width"], "height": r["height"]})
    return {"pages": pages, "num_pages": n}
