"""Text embeddings. Default: BAAI/bge-small-en-v1.5 via sentence-transformers (CPU, ~130 MB).
Falls back to dependency-free hashing embeddings when the model is unavailable or DOCMIND_EMBED_MODEL=hashing."""
import hashlib
import math
import re
import threading
import time
from collections import Counter

import numpy as np

from . import config

DIM = 1024  # hashing embedding size
STOP = set("a an the of to in on for and or is are was were be by with as at from that this it its which what how "
           "did does do has have had than then into about their there between over under per".split())
QUERY_PREFIX = "Represent this sentence for searching relevant passages: "  # bge models embed queries with an instruction
_st: dict = {"model": None, "state": "idle", "device": "cpu", "error": None}  # state: idle | loading | ready | unavailable
_ready = threading.Event()
_lock = threading.Lock()


def tokens(text: str) -> list[str]:
    return [t for t in re.findall(r"[a-z0-9$%.,]+", text.lower()) if t.strip(".,")]


def keywords(text: str) -> list[str]:
    return [t.strip(".,") for t in tokens(text) if t.strip(".,") not in STOP and len(t.strip(".,")) > 1]


def _h(s: str) -> int:
    return int.from_bytes(hashlib.md5(s.encode()).digest()[:4], "little")


def _hash_embed(text: str) -> np.ndarray:
    v = np.zeros(DIM, dtype=np.float32)
    w = keywords(text)
    grams = w + [a + "_" + b for a, b in zip(w, w[1:])]
    for g, c in Counter(grams).items():
        h = _h(g)
        v[h % DIM] += (1 + math.log(c)) * (1 if (h >> 16) & 1 else -1) * (1.0 if "_" not in g else 0.7)
    n = np.linalg.norm(v)
    return v / n if n else v


def _warm() -> None:
    """Fetches (if needed) and loads the embedding model in the background."""
    try:
        from . import downloader, gpu
        if not downloader.complete(config.EMBED_MODEL):
            downloader.start(config.EMBED_MODEL)
            while downloader.status(config.EMBED_MODEL)["downloading"]:
                time.sleep(2)
        if not downloader.complete(config.EMBED_MODEL):
            raise RuntimeError("download incomplete")
        with gpu.import_lock:
            from sentence_transformers import SentenceTransformer
        src = str(downloader.snapshot(config.EMBED_MODEL) or config.EMBED_MODEL)
        g = gpu.info(0)
        want = config.EMBED_DEVICE if config.EMBED_DEVICE in ("cuda", "cpu") else ("cuda" if g and g["free_mb"] > 1500 else "cpu")
        try:
            model = SentenceTransformer(src, device=want)
        except Exception:
            want, model = "cpu", SentenceTransformer(src, device="cpu")
        _st.update(model=model, state="ready", device=want, error=None)
    except Exception as e:
        _st.update(state="unavailable", error=f"{type(e).__name__}: {e}"[:200])
        print(f"[embeddings] {config.EMBED_MODEL} unavailable ({_st['error']}); using hashing embeddings", flush=True)
    finally:
        _ready.set()


def warmup() -> None:
    """Starts loading the embedding model without waiting for it."""
    if config.EMBED_MODEL in ("", "hashing"):
        _st["state"] = "unavailable"
        _ready.set()
        return
    with _lock:
        if _st["state"] != "idle":
            return
        _st["state"] = "loading"
    threading.Thread(target=_warm, daemon=True, name="embedder-warmup").start()


def _model():
    """The neural model when it is ready, else None (callers fall back to hashing, and vectors are rebuilt automatically
    once the model arrives). Waits briefly only when the weights are already on disk, i.e. when loading takes seconds."""
    if _st["state"] == "idle":
        warmup()
    if _st["state"] == "loading":
        from . import downloader
        if downloader.complete(config.EMBED_MODEL):
            _ready.wait(30)
    return _st["model"] if _st["state"] == "ready" else None


def status() -> dict:
    return {"model": config.EMBED_MODEL, "state": _st["state"], "device": _st["device"] if _st["state"] == "ready" else None, "error": _st["error"]}


def signature() -> str:
    """Identifies the active embedding space; stored vectors from another space must be rebuilt."""
    return config.EMBED_MODEL if _model() is not None else "hashing"


def neural() -> bool:
    return _model() is not None


def embed_signed(texts: list[str], batch: int = 64, progress=None) -> tuple[np.ndarray, str]:
    """Document vectors together with the signature of the space they live in (they can never disagree).
    `progress(done, total)` is called after each batch."""
    m = _model()
    if m is None:
        return (np.stack([_hash_embed(t) for t in texts]) if texts else np.zeros((0, DIM), np.float32)), "hashing"
    parts = []
    for i in range(0, len(texts), batch):
        parts.append(np.asarray(m.encode(texts[i:i + batch], normalize_embeddings=True, batch_size=batch, show_progress_bar=False), dtype=np.float32))
        if progress:
            progress(min(i + batch, len(texts)), len(texts))
    return (np.vstack(parts) if parts else np.zeros((0, 384), np.float32)), config.EMBED_MODEL


def embed(texts: list[str], query: bool = False) -> np.ndarray:
    m = _model()
    if m is not None:
        if query:
            texts = [QUERY_PREFIX + t for t in texts]
        return np.asarray(m.encode(texts, normalize_embeddings=True, batch_size=64, show_progress_bar=False), dtype=np.float32)
    return np.stack([_hash_embed(t) for t in texts]) if texts else np.zeros((0, DIM), np.float32)


def calibrate(score: float) -> float:
    """Maps a raw cosine similarity onto roughly 0..1 where ~0.15 means "barely related" for either embedding kind.
    Neural sentence embeddings give unrelated text ~0.3 cosine, hashing embeddings ~0.0."""
    return max(0.0, (score - 0.30) / 0.55) if neural() else max(score, 0.0)
