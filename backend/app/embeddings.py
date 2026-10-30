"""Text embeddings. Default: BAAI/bge-small-en-v1.5 via sentence-transformers (CPU, ~130 MB).
Falls back to dependency-free hashing embeddings when the model is unavailable or DOCMIND_EMBED_MODEL=hashing."""
import hashlib
import math
import re
import threading
from collections import Counter

import numpy as np

from . import config

DIM = 1024  # hashing embedding size
STOP = set("a an the of to in on for and or is are was were be by with as at from that this it its which what how "
           "did does do has have had than then into about their there between over under per".split())
QUERY_PREFIX = "Represent this sentence for searching relevant passages: "  # bge models embed queries with an instruction
_st = {"model": None, "tried": False}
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


def _model():
    with _lock:
        if not _st["tried"]:
            _st["tried"] = True
            if config.EMBED_MODEL and config.EMBED_MODEL != "hashing":
                try:
                    from sentence_transformers import SentenceTransformer
                    _st["model"] = SentenceTransformer(config.EMBED_MODEL, device="cpu")  # keep VRAM free for the VLM
                except Exception as e:
                    print(f"[embeddings] {config.EMBED_MODEL} unavailable ({type(e).__name__}); using hashing embeddings", flush=True)
    return _st["model"]


def signature() -> str:
    """Identifies the active embedding space; stored vectors from another space must be rebuilt."""
    return config.EMBED_MODEL if _model() is not None else "hashing"


def neural() -> bool:
    return _model() is not None


def embed(texts: list[str], query: bool = False) -> np.ndarray:
    m = _model()
    if m is not None:
        if query:
            texts = [QUERY_PREFIX + t for t in texts]
        return np.asarray(m.encode(texts, normalize_embeddings=True, batch_size=32, show_progress_bar=False), dtype=np.float32)
    return np.stack([_hash_embed(t) for t in texts]) if texts else np.zeros((0, DIM), np.float32)


def calibrate(score: float) -> float:
    """Maps a raw cosine similarity onto roughly 0..1 where ~0.15 means "barely related" for either embedding kind.
    Neural sentence embeddings give unrelated text ~0.3 cosine, hashing embeddings ~0.0."""
    return max(0.0, (score - 0.30) / 0.55) if neural() else max(score, 0.0)
