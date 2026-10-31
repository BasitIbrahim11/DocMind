"""OCR for scanned pages. RapidOCR (PaddleOCR models on ONNX, CPU) is fast and runs in the parsing workers; Qwen3-VL
transcribes layout, tables and handwriting better. `auto` runs RapidOCR first and hands low-confidence pages to the model."""
import json
import os
import threading

from . import config

LOW_CONFIDENCE = 0.80
# Detector input size (the recogniser reads crops of the same resized image). 960 was faster but on a 130 dpi A4 scan it skipped a whole
# paragraph line and misread "million" as "milion"; 1280 found every line with no misreads for about 13% more time, and evidence
# highlighting can only mark lines the detector found. (1280 more often runs words together; evidence.py splits those using the
# recogniser's own character positions.) Larger recogniser batches are slower.
DETECT_SIDE = int(os.getenv("DOCMIND_OCR_DETECT_SIDE", "1280"))
_local = threading.local()


def _words(text: str, chars: list, quads: list) -> tuple[list, list] | None:
    """The words of an OCR line with the box each one occupies, plus the horizontal extent of every character, all from the recogniser's
    own per-character positions (nothing is interpolated). None when the characters don't add up to the line's text, so the caller
    falls back to the line's box."""
    if len(chars) != len(quads) or "".join(chars) != text:
        return None
    ext = [(min(p[0] for p in q), max(p[0] for p in q)) for q in quads]
    words, cur = [], []
    for ch, q in list(zip(chars, quads)) + [(" ", None)]:
        if ch.isspace():
            if cur:
                xs = [p[0] for _, qq in cur for p in qq]
                ys = [p[1] for _, qq in cur for p in qq]
                words.append(("".join(c for c, _ in cur), [min(xs), min(ys), max(xs), max(ys)]))
                cur = []
        else:
            cur.append((ch, q))
    return words, [list(e) for e in ext]


def rapid(png: bytes) -> tuple[str, float, list] | None:
    """(text, mean confidence, segments) from RapidOCR, or None when it isn't installed. A segment is (text, [x0, y0, x1, y1], words, char extents) in
    image pixels: the detected text line, its words and the x-extent of each character (None if unknown), kept so evidence can be
    highlighted where the text really is. Safe to call from worker processes:
    imports no model code, and each thread/process builds its own engine (2 ONNX threads: more doesn't make a page faster)."""
    if not hasattr(_local, "engine"):
        try:
            from rapidocr_onnxruntime import RapidOCR
            _local.engine = RapidOCR(intra_op_num_threads=2, inter_op_num_threads=1, max_side_len=DETECT_SIDE)
        except Exception:
            _local.engine = None
    if not _local.engine:
        return None
    res, _ = _local.engine(png, return_word_box=True)
    if not res:
        return "", 0.0, []
    # sort boxes top-to-bottom, left-to-right, group into lines
    items = sorted(((r[0][0][1], r[0][0][0], r[1]) for r in res))
    lines, cur, last = [], [], None
    for y, _x, t in items:
        if last is not None and abs(y - last) > 12:
            lines.append(" ".join(cur))
            cur = []
        cur.append(t)
        last = y
    if cur:
        lines.append(" ".join(cur))
    segs = []
    for r in res:
        w = _words(r[1], r[4], r[3]) if len(r) >= 5 else None
        segs.append((r[1], [min(p[0] for p in r[0]), min(p[1] for p in r[0]), max(p[0] for p in r[0]), max(p[1] for p in r[0])],
                     w[0] if w else None, w[1] if w else None))
    return "\n".join(lines), sum(float(r[2]) for r in res) / len(res), segs


SAVED_VERSION = 2  # 2: lines carry word boxes and per-character extents


def save_page(path, segs: list, scale: float) -> list[dict]:
    """Writes the OCR lines of a page in PDF points (`scale` converts image pixels): text, line box, words and character extents."""
    r = lambda b: [round(v * scale, 1) for v in b]
    lines = [{"text": t, "box": r(b), **({"words": [{"t": w, "box": r(wb)} for w, wb in words], "cx": [r([x0, 0, x1, 0])[::2] for x0, x1 in cx]} if words else {})}
             for t, b, words, cx in segs]
    path.write_text(json.dumps({"v": SAVED_VERSION, "lines": lines}))
    return lines


def load_page(path) -> list[dict] | None:
    """The saved lines of a page, or None when there is no file or it predates the current format (the caller reads the page again)."""
    try:
        d = json.loads(path.read_text())
    except (OSError, ValueError):
        return None
    return d["lines"] if isinstance(d, dict) and d.get("v") == SAVED_VERSION else None


def _vlm(png: bytes) -> str | None:
    from . import llm
    return llm.chat("Transcribe all text on this page faithfully, in reading order. Render tables as markdown tables. "
                    "Output only the transcription.", images=[png], max_tokens=3000)


def finish(png: bytes, first: tuple[str, float, list] | None) -> tuple[str, str]:
    """Decides the final transcription given RapidOCR's result (computed earlier in a worker). Returns (text, engine)."""
    from . import llm
    mode = config.OCR_ENGINE
    if mode != "vlm" and first is not None and (mode == "rapidocr" or not llm.vision() or (first[0] and first[1] >= LOW_CONFIDENCE)):
        return first[0].strip(), "rapidocr"
    t = _vlm(png) if llm.vision() else None
    if t:
        return t.strip(), "vlm"
    return (first[0].strip(), "rapidocr") if first is not None else ("", "none")


def ocr_image(png: bytes) -> tuple[str, str]:
    """Returns (text, engine name)."""
    try:
        first = rapid(png) if config.OCR_ENGINE != "vlm" else None
    except Exception:
        first = None
    return finish(png, first)
