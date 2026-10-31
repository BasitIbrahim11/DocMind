"""Image preparation shared by every model backend."""
import io

from PIL import Image

PATCH = 32  # pixels covered by one visual token (16 px patches, merged 2x2)


def fit(png: bytes, max_tokens: int) -> Image.Image:
    """RGB image downscaled (never upscaled) to at most `max_tokens` visual tokens."""
    im = Image.open(io.BytesIO(png)).convert("RGB")
    budget = max_tokens * PATCH * PATCH
    w, h = im.size
    if w * h > budget:
        s = (budget / (w * h)) ** 0.5
        im = im.resize((max(PATCH, int(w * s)), max(PATCH, int(h * s))), Image.LANCZOS)
    return im


def fit_png(png: bytes, max_tokens: int) -> bytes:
    buf = io.BytesIO()
    fit(png, max_tokens).save(buf, "PNG")
    return buf.getvalue()
