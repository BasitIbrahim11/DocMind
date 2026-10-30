"""Hybrid retrieval: dense vectors (FAISS when installed, NumPy otherwise) + BM25, merged with reciprocal-rank fusion."""
import math
from collections import Counter

import numpy as np

from . import embeddings


class VectorIndex:
    """Inner-product index over L2-normalised vectors. Built once per document and cached with it."""

    def __init__(self, matrix: np.ndarray):
        self.matrix = np.ascontiguousarray(matrix, dtype=np.float32)
        self._faiss = None
        if len(self.matrix):
            try:
                import faiss
                self._faiss = faiss.IndexFlatIP(self.matrix.shape[1])
                self._faiss.add(self.matrix)
            except ImportError:
                pass

    def search(self, q: np.ndarray, k: int) -> list[tuple[int, float]]:
        if not len(self.matrix):
            return []
        k = min(k, len(self.matrix))
        q = q.reshape(1, -1).astype(np.float32)
        if self._faiss is not None:
            s, i = self._faiss.search(q, k)
            return [(int(a), float(b)) for a, b in zip(i[0], s[0]) if a >= 0]
        s = self.matrix @ q[0]
        top = np.argsort(-s)[:k]
        return [(int(i), float(s[i])) for i in top]

    @property
    def backend(self) -> str:
        return "faiss" if self._faiss is not None else "numpy"


class BM25:
    def __init__(self, texts: list[str], k1: float = 1.4, b: float = 0.75):
        self.docs = [Counter(embeddings.keywords(t)) for t in texts]
        self.len = np.array([sum(d.values()) for d in self.docs], dtype=np.float32)
        self.avg = float(self.len.mean()) if len(self.len) else 1.0
        df = Counter(w for d in self.docs for w in d)
        n = len(self.docs)
        self.idf = {w: math.log(1 + (n - c + 0.5) / (c + 0.5)) for w, c in df.items()}
        self.k1, self.b = k1, b

    def scores(self, query: str) -> np.ndarray:
        out = np.zeros(len(self.docs), dtype=np.float32)
        terms = set(embeddings.keywords(query))
        for i, d in enumerate(self.docs):
            norm = self.k1 * (1 - self.b + self.b * self.len[i] / (self.avg or 1))
            out[i] = sum(self.idf.get(t, 0) * d[t] * (self.k1 + 1) / (d[t] + norm) for t in terms if t in d)
        return out


def fuse(rankings: list[list[int]], k: int = 60) -> dict[int, float]:
    """Reciprocal-rank fusion: robust to the different score scales of dense and lexical retrieval."""
    out: dict[int, float] = {}
    for r in rankings:
        for pos, idx in enumerate(r):
            out[idx] = out.get(idx, 0.0) + 1.0 / (k + pos + 1)
    return out
