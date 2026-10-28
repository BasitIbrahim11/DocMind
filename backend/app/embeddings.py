"""Embeddings + vector search. Default: dependency-free hashing embeddings. Optional: sentence-transformers, FAISS."""
import hashlib
import math
import re
from collections import Counter

import numpy as np

from . import config

DIM = 1024
STOP = set("a an the of to in on for and or is are was were be by with as at from that this it its which what how "
           "did does do has have had than then into about their there between over under per".split())
_st = {"model": None, "tried": False}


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
    if not _st["tried"]:
        _st["tried"] = True
        if config.EMBED_MODEL:
            try:
                from sentence_transformers import SentenceTransformer
                _st["model"] = SentenceTransformer(config.EMBED_MODEL)
            except Exception:
                pass
    return _st["model"]


def signature() -> str:
    """Identifies the active embedding space; stored vectors from another space must be rebuilt."""
    return config.EMBED_MODEL if _model() is not None else "hashing"


def embed(texts: list[str]) -> np.ndarray:
    m = _model()
    if m is not None:
        return np.asarray(m.encode(texts, normalize_embeddings=True), dtype=np.float32)
    return np.stack([_hash_embed(t) for t in texts]) if texts else np.zeros((0, DIM), np.float32)


def search(matrix: np.ndarray, q: np.ndarray, k: int) -> list[tuple[int, float]]:
    if len(matrix) == 0:
        return []
    k = min(k, len(matrix))
    try:
        import faiss
        idx = faiss.IndexFlatIP(matrix.shape[1])
        idx.add(np.ascontiguousarray(matrix))
        s, i = idx.search(q.reshape(1, -1).astype(np.float32), k)
        return [(int(a), float(b)) for a, b in zip(i[0], s[0]) if a >= 0]
    except ImportError:
        s = matrix @ q
        top = np.argsort(-s)[:k]
        return [(int(i), float(s[i])) for i in top]
