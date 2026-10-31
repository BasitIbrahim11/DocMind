"""Visual intelligence: figure/chart cropping and analysis (VLM when available, OCR/labels otherwise)."""
import json

import pymupdf as fitz

from . import config, llm, ocr

LABEL_REACH = 24  # points around a figure within which short text (value labels, ticks) is pulled into its crop

PROMPT = """Analyze this figure from a document (caption: "{caption}").
Surrounding page text for context:
{context}

Reason step by step: identify the figure type, read axes/legends, read each value, check it against the text, then interpret what it means for the document.
IMPORTANT: numbers printed on the chart (value labels, data labels, the "Chart labels" in the context) are authoritative - copy them exactly. Only estimate a value from bar height or line position when no number is printed for it.
Reply as JSON with keys:
"reasoning" [str] (your steps, incl. how values were read and any uncertainty),
"type" (bar chart | line chart | pie chart | scatter | table image | diagram | screenshot | photo | map | other),
"title", "description" (4-6 sentences: what it shows, how the values compare and what drives the pattern),
"axes" {{"x": str, "y": str, "unit": str}} (null if not applicable),
"series": [{{"name": str, "points": [{{"label": str, "value": number}}]}}]  (read values as precisely as possible, estimate if needed),
"trend" (overall pattern, peaks, drops), "key_insights": [str, ...], "anomalies": [str, ...], "relevance": str (why this figure matters in the document)."""


QUICK_PROMPT = """Describe this figure from a document (caption: "{caption}"). Context from the page:
{context}

Numbers printed on the chart (value labels, the "Chart labels" in the context) are authoritative - copy them exactly.
Reply as JSON with keys: "type" (bar chart | line chart | pie chart | scatter | table image | diagram | screenshot | photo | map | other),
"title", "description" (max 2 sentences), "series": [{{"name": str, "points": [{{"label": str, "value": number}}]}}] (only if values are readable, else []),
"trend" (one short sentence or null)."""


BALANCED_PROMPT = """Analyze this figure from a document (caption: "{caption}"). Context from the page:
{context}

Numbers printed on the chart (value labels, the "Chart labels" in the context) are authoritative - copy them exactly.
Reply as JSON with keys: "type" (bar chart | line chart | pie chart | scatter | table image | diagram | screenshot | photo | map | other),
"title", "description" (3-4 sentences: what it shows and why it matters in the document),
"series": [{{"name": str, "points": [{{"label": str, "value": number}}]}}] (the values you can read, else []),
"trend" (one or two sentences), "key_insights": [2-3 short strings]."""

# analysis depth -> (prompt, token budget). Short is what indexing runs; detailed adds step-by-step reasoning, anomalies and relevance.
DEPTHS = {"short": (QUICK_PROMPT, 500), "balanced": (BALANCED_PROMPT, 1000), "detailed": (PROMPT, 1800)}
_LEGACY_DEPTH = {"quick": "short", "full": "detailed", None: "detailed"}  # analyses saved before the three depths existed


def _dir(doc_id):
    return config.DATA_DIR / doc_id


def list_figures(pages: list[dict]) -> list[dict]:
    out = []
    for p in pages:
        i = 0
        for e in p["elements"]:
            if e["kind"] == "figure":
                out.append({"page": p["page"], "index": i, "bbox": e["bbox"], "caption": e["text"],
                            "vector": bool(e.get("vector"))})
                i += 1
    return out


def crop_png(doc_id: str, source: str, page: int, bbox, dpi: int = 160) -> bytes:
    d = fitz.open(_dir(doc_id) / source)
    try:
        p = d[page - 1]
        box = fitz.Rect(bbox)
        # Value labels and axis ticks often sit just outside the detected drawings (e.g. the number above the tallest bar).
        # Grow the crop to include short words within a label's reach so the model sees every printed value.
        reach = fitz.Rect(box.x0 - LABEL_REACH, box.y0 - LABEL_REACH, box.x1 + LABEL_REACH, box.y1 + LABEL_REACH)
        for w in p.get_text("words"):
            wr = fitz.Rect(w[:4]) * p.rotation_matrix  # the box is in the page as displayed; words are measured unrotated
            if len(w[4]) <= 12 and reach.intersects(wr) and not box.contains(wr):
                box.include_rect(wr)
        r = fitz.Rect(box.x0 - 6, box.y0 - 6, box.x1 + 6, box.y1 + 6).intersect(p.rect)
        return p.get_pixmap(dpi=dpi, clip=r).tobytes("png")
    finally:
        d.close()


def compose(res: dict) -> str:
    lines = []
    if res.get("title") or res.get("type"):
        lines.append(f"{res.get('type', 'figure')}: {res.get('title') or ''}".strip())
    if res.get("caption"):
        lines.append(f"Caption: {res['caption']}")
    if res.get("description"):
        lines.append(res["description"])
    ax = res.get("axes")
    if isinstance(ax, dict):
        lines.append(f"Axes: x={ax.get('x')}, y={ax.get('y')} {ax.get('unit') or ''}".strip())
    for s in (res.get("series") if isinstance(res.get("series"), list) else []):
        try:
            pts = ", ".join(f"{p['label']}={p['value']}" for p in s.get("points", []))
            lines.append(f"Series {s.get('name')}: {pts}")
        except Exception:
            pass
    if res.get("trend"):
        lines.append(f"Trend: {res['trend']}")
    for k in llm.as_list(res.get("key_insights")):
        lines.append(f"Insight: {k}")
    if res.get("ocr_text"):
        lines.append(f"Text in figure: {res['ocr_text'][:500]}")
    return "\n".join(str(l) for l in lines)


def cached(doc_id: str, page: int, idx: int) -> dict | None:
    f = _dir(doc_id) / "visuals" / f"{page}_{idx}.json"
    if not f.exists():
        return None
    res = json.loads(f.read_text())
    if res.get("method") == "vlm":
        res["depth"] = _LEGACY_DEPTH.get(res.get("depth"), res.get("depth"))
    return res


def analyze(doc_id: str, source: str, fig: dict, force: bool = False, depth: str | None = None) -> dict:
    """Reads a figure with the vision model at one of three depths (see DEPTHS). A saved analysis is reused unless `force`, or
    unless a specific `depth` is asked for and the saved one was made at another; depth=None accepts whatever is saved
    (and runs a short analysis when nothing is)."""
    if depth is not None and depth not in DEPTHS:
        raise ValueError("depth must be short, balanced or detailed")
    if not force:
        c = cached(doc_id, fig["page"], fig["index"])
        if c and (c["method"] == "vlm" or not llm.available()) and (depth is None or c.get("depth") == depth or c["method"] != "vlm"):
            return c
    depth = depth or "short"
    png = crop_png(doc_id, source, fig["page"], fig["bbox"])
    res = {"page": fig["page"], "index": fig["index"], "bbox": fig["bbox"], "caption": fig["caption"], "method": "basic"}
    if llm.available():
        from . import store
        ctx = store.page_text(doc_id, fig["page"])[:1800]
        prompt, budget = DEPTHS[depth]
        data = llm.chat_json(prompt.format(caption=fig["caption"][:200], context=ctx), images=[png], max_tokens=budget)
        if data:
            res.update(data)
            res.update(method="vlm", depth=depth)
    if res["method"] == "basic":
        text, _ = ocr.ocr_image(png)
        res["ocr_text"] = text
        res["type"] = "chart" if fig.get("vector") else "figure"
        res["description"] = fig["caption"] or "Figure (connect a vision model for a full analysis)."
    res["summary"] = compose(res)
    d = _dir(doc_id) / "visuals"
    d.mkdir(exist_ok=True)
    (d / f"{fig['page']}_{fig['index']}.json").write_text(json.dumps(res))
    return res


def enrich_chunks(doc_id: str, source: str, chunks: list[dict], limit: int = 8, progress=None) -> None:
    """Replaces the text of the largest figure chunks with a quick visual analysis so charts become searchable.
    The rest keep their captions and are analysed in full when the user opens them (Visual Intelligence)."""
    def area(c):
        b = c["bbox"] or [0, 0, 0, 0]
        return (b[2] - b[0]) * (b[3] - b[1])
    figs = sorted((c for c in chunks if c["kind"] == "figure" and area(c) > 60 * 60), key=area, reverse=True)[:limit]
    for n, c in enumerate(figs, 1):
        if progress:
            progress(n, len(figs))
        try:
            res = analyze(doc_id, source, {"page": c["page"], "index": c.get("fig_idx", 0), "bbox": c["bbox"],
                                           "caption": c["text"] if not c["text"].startswith("[Figure") else "",
                                           "vector": False}, depth="short")
            if res.get("summary"):
                c["text"] = res["summary"]
        except Exception:
            pass
