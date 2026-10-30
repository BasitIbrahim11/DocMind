"""OCR for scanned pages. RapidOCR (PaddleOCR models on ONNX, CPU) is fast; Qwen3-VL transcribes layout, tables and
handwriting better. `auto` runs RapidOCR first and hands low-confidence pages to the VLM."""
from . import config, llm

_engine = {"rapid": None, "tried": False}
LOW_CONFIDENCE = 0.80


def _rapid(png: bytes) -> tuple[str, float] | None:
    """Returns (text, mean confidence), or None when RapidOCR isn't installed."""
    if not _engine["tried"]:
        _engine["tried"] = True
        try:
            from rapidocr_onnxruntime import RapidOCR
            _engine["rapid"] = RapidOCR()
        except Exception:
            pass
    if not _engine["rapid"]:
        return None
    res, _ = _engine["rapid"](png)
    if not res:
        return "", 0.0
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
    return "\n".join(lines), sum(float(s) for _, _, s in res) / len(res)


def _vlm(png: bytes) -> str | None:
    return llm.chat("Transcribe all text on this page faithfully, in reading order. Render tables as markdown tables. "
                    "Output only the transcription.", images=[png], max_tokens=3000)


def ocr_image(png: bytes) -> tuple[str, str]:
    """Returns (text, engine name)."""
    mode = config.OCR_ENGINE
    if mode != "vlm":
        try:
            r = _rapid(png)
        except Exception:
            r = None
        if r is not None and (mode == "rapidocr" or not llm.available() or (r[0] and r[1] >= LOW_CONFIDENCE)):
            return r[0].strip(), "rapidocr"
    else:
        r = None
    t = _vlm(png) if llm.vision() else None
    if t:
        return t.strip(), "vlm"
    return (r[0].strip(), "rapidocr") if r is not None else ("", "none")
