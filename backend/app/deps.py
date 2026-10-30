"""Shared request helpers: document ownership, upload validation and per-user rate limiting."""
import threading
import time
from collections import defaultdict, deque

from fastapi import Depends, HTTPException

from . import store
from .auth_routes import current_user

ALLOWED = {"pdf", "png", "jpg", "jpeg", "bmp", "tiff", "tif", "webp", "xps", "epub"}
_MAGIC = {  # extension -> accepted leading bytes; stops renamed executables and HTML from entering the pipeline
    "pdf": (b"%PDF",), "png": (b"\x89PNG",), "jpg": (b"\xff\xd8\xff",), "jpeg": (b"\xff\xd8\xff",), "bmp": (b"BM",),
    "tif": (b"II*\x00", b"MM\x00*"), "tiff": (b"II*\x00", b"MM\x00*"), "webp": (b"RIFF",), "xps": (b"PK",), "epub": (b"PK",),
}


def own(doc_id: str, user: dict) -> dict:
    """The document's metadata, or 404 when it doesn't exist or belongs to someone else."""
    m = store.get_meta(doc_id)
    if not m or m.get("owner") != user["id"]:
        raise HTTPException(404, "Document not found")
    return m


def public(m: dict) -> dict:
    return {k: v for k, v in m.items() if k != "owner"}


def history(h: list[dict] | None) -> list[dict]:
    return [{"q": str(t.get("q", "")), "a": str(t.get("a", ""))} for t in (h or [])[-8:] if isinstance(t, dict)]


def valid_upload(ext: str, head: bytes) -> bool:
    return ext in _MAGIC and head.startswith(_MAGIC[ext])


class _Window:
    """Sliding-window counter, in memory (one process serves the API)."""

    def __init__(self):
        self.hits: dict[tuple, deque] = defaultdict(deque)
        self.lock = threading.Lock()

    def check(self, key: tuple, limit: int, per: float) -> int:
        """0 when allowed, else the seconds to wait."""
        now = time.time()
        with self.lock:
            q = self.hits[key]
            while q and now - q[0] > per:
                q.popleft()
            if len(q) >= limit:
                return int(per - (now - q[0])) + 1
            q.append(now)
            return 0


_win = _Window()


def limited(bucket: str, limit: int, per: float = 60):
    """Dependency factory: at most `limit` calls per `per` seconds per user for this bucket."""
    def dep(user: dict = Depends(current_user)) -> dict:
        wait = _win.check((user["id"], bucket), limit, per)
        if wait:
            raise HTTPException(429, f"Too many requests. Try again in {wait}s.", headers={"Retry-After": str(wait)})
        return user
    return dep


ai_user = limited("ai", 40)  # model calls are expensive; 40 a minute is far above human use
heavy_user = limited("heavy", 12)  # whole-document passes (extract, compare, scan, figure analysis)
