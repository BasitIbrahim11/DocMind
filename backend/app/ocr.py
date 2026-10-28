"""OCR chain: RapidOCR (PaddleOCR models via ONNX) -> pytesseract -> VLM transcription -> nothing."""
import io

from . import llm

_engine = {"rapid": None, "tried": False}


def _rapid(png: bytes) -> str | None:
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
        return ""
    # sort boxes top-to-bottom, left-to-right, group into lines
    items = sorted(((b[0][1], b[0][0], t) for b, t, _ in res))
    lines, cur, last = [], [], None
    for y, x, t in items:
        if last is not None and abs(y - last) > 12:
            lines.append(" ".join(cur)); cur = []
        cur.append(t); last = y
    if cur:
        lines.append(" ".join(cur))
    return "\n".join(lines)


def _tesseract(png: bytes) -> str | None:
    try:
        import pytesseract
        from PIL import Image
        return pytesseract.image_to_string(Image.open(io.BytesIO(png)))
    except Exception:
        return None


def _vlm(png: bytes) -> str | None:
    return llm.chat("Transcribe all text on this page faithfully. Render tables as markdown. Output only the text.",
                    images=[png], max_tokens=3000)


def ocr_image(png: bytes) -> tuple[str, str]:
    for name, fn in (("rapidocr", _rapid), ("tesseract", _tesseract), ("vlm", _vlm)):
        try:
            t = fn(png)
        except Exception:
            t = None
        if t is not None:
            return t.strip(), name
    return "", "none"
