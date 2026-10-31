"""OCR for scanned pages. RapidOCR (PaddleOCR models on ONNX, CPU) is fast and runs in the parsing workers; Qwen3-VL
transcribes layout, tables and handwriting better. `auto` runs RapidOCR first and hands low-confidence pages to the model."""
import os
import threading

from . import config

LOW_CONFIDENCE = 0.80
# Detector input size. Measured on dense text pages against their real text layers: 960 is as accurate as the 2000 default
# (similarity 0.954 vs 0.954) and 30-50% faster (recognition still reads full-resolution crops). Larger recogniser batches are slower.
DETECT_SIDE = int(os.getenv("DOCMIND_OCR_DETECT_SIDE", "960"))
_local = threading.local()


def rapid(png: bytes) -> tuple[str, float, list] | None:
    """(text, mean confidence, segments) from RapidOCR, or None when it isn't installed. A segment is (text, [x0, y0, x1, y1]) in
    image pixels: the detected text line, kept so evidence can be highlighted where the text really is. Safe to call from worker processes:
    imports no model code, and each thread/process builds its own engine (2 ONNX threads: more doesn't make a page faster)."""
    if not hasattr(_local, "engine"):
        try:
            from rapidocr_onnxruntime import RapidOCR
            _local.engine = RapidOCR(intra_op_num_threads=2, inter_op_num_threads=1, max_side_len=DETECT_SIDE)
        except Exception:
            _local.engine = None
    if not _local.engine:
        return None
    res, _ = _local.engine(png)
    if not res:
        return "", 0.0, []
    # sort boxes top-to-bottom, left-to-right, group into lines
    items = sorted(((b[0][1], b[0][0], t) for b, t, _ in res))
    lines, cur, last = [], [], None
    for y, _x, t in items:
        if last is not None and abs(y - last) > 12:
            lines.append(" ".join(cur))
            cur = []
        cur.append(t)
        last = y
    if cur:
        lines.append(" ".join(cur))
    segs = [(t, [min(p[0] for p in b), min(p[1] for p in b), max(p[0] for p in b), max(p[1] for p in b)]) for b, t, _ in res]
    return "\n".join(lines), sum(float(s) for _, _, s in res) / len(res), segs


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
