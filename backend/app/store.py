"""Filesystem-backed document store + in-memory vector index."""
import json
import os
import re
import shutil
import threading
import time
import uuid
from datetime import datetime, timezone

import numpy as np

from . import auth, config, embeddings, llm, parser, retrieval, visual

_lock = threading.Lock()
_cache_lock = threading.Lock()
_cache: dict[str, dict] = {}  # doc id -> loaded document (insertion-ordered: oldest first)
CACHE_DOCS = 24


def _dir(doc_id):
    # ids come from request bodies too; anything but our own 12-hex ids must never reach the filesystem
    if not re.fullmatch(r"[0-9a-f]{12}", doc_id or ""):
        return config.DATA_DIR / "_invalid"
    return config.DATA_DIR / doc_id


def _read_json(p):
    for _ in range(5):  # tolerate a concurrent writer
        try:
            return json.loads(p.read_text())
        except FileNotFoundError:
            return None
        except ValueError:
            time.sleep(0.02)
    return None


def list_docs(owner: int | None = None) -> list[dict]:
    out = [m for p in config.DATA_DIR.glob("*/meta.json") if (m := _read_json(p)) and (owner is None or m.get("owner") == owner)]
    return sorted(out, key=lambda m: m["created"], reverse=True)


def get_meta(doc_id: str) -> dict | None:
    return _read_json(_dir(doc_id) / "meta.json")


def _atomic(path, data: str):
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(data)
    os.replace(tmp, path)


def _atomic_npy(path, arr):
    tmp = path.with_name(path.name + ".tmp")
    with open(tmp, "wb") as f:
        np.save(f, arr)
    os.replace(tmp, path)


def _write_meta(doc_id: str, m: dict):
    d = _dir(doc_id)
    if not d.exists():
        return
    _atomic(d / "meta.json", json.dumps(m))  # readers never see a half-written file


def _set_meta(doc_id: str, **kw):
    with _lock:
        m = get_meta(doc_id) or {}
        m.update(kw)
        _write_meta(doc_id, m)


def create(filename: str, content: bytes, owner: int) -> dict:
    doc_id = uuid.uuid4().hex[:12]
    d = _dir(doc_id)
    d.mkdir(parents=True)
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else "pdf"
    (d / f"source.{ext}").write_bytes(content)
    meta = {"id": doc_id, "owner": owner, "name": filename, "status": "processing", "stage": "Queued", "progress": 0, "num_pages": 0,
            "size": len(content), "created": datetime.now(timezone.utc).isoformat(), "error": None,
            "source": f"source.{ext}", "enriching": False}
    _write_meta(doc_id, meta)
    return meta


def _persist(doc_id: str, pages=None, chunks=None, emb=None):
    d = _dir(doc_id)
    if pages is not None:
        _atomic(d / "pages.json", json.dumps(pages))
    if chunks is not None:
        _atomic(d / "chunks.json", json.dumps(chunks))
    if emb is not None:
        _atomic_npy(d / "emb.npy", emb)
    with _cache_lock:
        _cache.pop(doc_id, None)


def _dir_bytes(d) -> int:
    return sum(f.stat().st_size for f in d.rglob("*") if f.is_file())


def _chunk_stats(chunks: list[dict]) -> dict:
    return {"text_blocks": sum(1 for c in chunks if c["kind"] == "text"),
            "indexed_pages": len({c["page"] for c in chunks if c.get("page")})}


def backfill(m: dict) -> dict:
    """Adds the dashboard statistics to documents indexed before they were tracked."""
    st = m.get("stats") or {}
    if m.get("status") != "ready" or ("text_blocks" in st and "indexed_pages" in st and "bytes" in m):
        return m
    kw = {}
    if "text_blocks" not in st or "indexed_pages" not in st:
        try:
            kw["stats"] = {**st, **_chunk_stats(json.loads((_dir(m["id"]) / "chunks.json").read_text()))}
        except (OSError, ValueError):
            return m
    if "bytes" not in m:
        kw["bytes"] = _dir_bytes(_dir(m["id"]))
    _set_meta(m["id"], **kw)
    return {**m, **kw}


def used_bytes(owner: int) -> int:
    return sum(m.get("bytes") or m.get("size") or 0 for m in list_docs(owner))


def recover() -> None:
    """Fix documents left half-processed by a crash or restart."""
    for m in list_docs():
        if m.get("status") == "processing":
            _set_meta(m["id"], status="error", error="Processing was interrupted (server restarted). Delete and re-upload.")
        elif m.get("enriching"):
            _set_meta(m["id"], enriching=False, stage="Ready")


def process(doc_id: str):
    with llm.background():  # indexing never delays an interactive question
        _process(doc_id)


def _process(doc_id: str):
    try:
        meta = get_meta(doc_id)
        d = _dir(doc_id)
        _set_meta(doc_id, stage="Reading pages")
        res = parser.parse_document(d / meta["source"], doc_id, d / "pages",
                                    lambda i, n: _set_meta(doc_id, progress=round(i / n * 0.8, 2), num_pages=n,
                                                           stage=f"Reading page {i}/{n}"))
        _set_meta(doc_id, stage="Indexing", progress=0.9)
        chunks = parser.build_chunks(doc_id, res["pages"])
        emb = embeddings.embed([f"{c['section']}\n{c['text']}" for c in chunks])
        _persist(doc_id, pages=res["pages"], chunks=chunks, emb=emb)
        _set_meta(doc_id, status="ready", stage="Ready", progress=1, num_pages=res["num_pages"], enriching=True,
                  embed=embeddings.signature(),
                  stats={"chunks": len(chunks),
                         "tables": sum(p["tables"] for p in res["pages"]),
                         "figures": sum(p["figures"] for p in res["pages"]),
                         **_chunk_stats(chunks)}, bytes=_dir_bytes(d))
        st = get_meta(doc_id)["stats"]
        auth.log_event(meta["owner"], "indexed", f"{meta['name']} indexed", f"{res['num_pages']} page{'s' if res['num_pages'] != 1 else ''}, {st['figures']} figure{'s' if st['figures'] != 1 else ''}")
        if st["tables"]:
            auth.log_event(meta["owner"], "tables", "Tables extracted", f"Found {st['tables']} table{'s' if st['tables'] != 1 else ''}")
        # Usable now; deeper AI enrichment continues in the background.
        try:
            _set_meta(doc_id, stage="Analysing figures")
            visual.enrich_chunks(doc_id, meta["source"], chunks)
            emb = embeddings.embed([f"{c['section']}\n{c['text']}" for c in chunks])
            _persist(doc_id, chunks=chunks, emb=emb)
            _set_meta(doc_id, stage="Building insights")
            from . import insights
            insights.build(doc_id)
            auth.log_event(meta["owner"], "summary", "Document summary generated", meta["name"])
            if st["figures"]:
                auth.log_event(meta["owner"], "figures", "Charts and figures analysed", f"Found {st['figures']} figure{'s' if st['figures'] != 1 else ''}")
        except Exception as e:
            print(f"[store] enrichment failed for {doc_id}: {type(e).__name__}: {e}", flush=True)
        _set_meta(doc_id, enriching=False, stage="Ready", bytes=_dir_bytes(d))
    except Exception as e:  # noqa
        _set_meta(doc_id, status="error", error=str(e))
        m = get_meta(doc_id)
        if m:
            auth.log_event(m["owner"], "error", "Processing failed", m["name"])


def delete(doc_id: str):
    with _cache_lock:
        _cache.pop(doc_id, None)
    shutil.rmtree(_dir(doc_id), ignore_errors=True)


def load(doc_id: str) -> dict | None:
    with _cache_lock:
        if doc_id in _cache:
            return _cache[doc_id]
    d = _dir(doc_id)
    if not (d / "chunks.json").exists():
        return None
    try:
        chunks = json.loads((d / "chunks.json").read_text())
        pages = json.loads((d / "pages.json").read_text())
        emb = np.load(d / "emb.npy")
    except (OSError, ValueError):
        return None
    meta = get_meta(doc_id)
    if meta and chunks and (meta.get("embed") != embeddings.signature() or emb.shape[0] != len(chunks)):
        # embedding model changed since indexing: rebuild vectors so retrieval stays consistent
        emb = embeddings.embed([f"{c['section']}\n{c['text']}" for c in chunks])
        _atomic_npy(d / "emb.npy", emb)
        _set_meta(doc_id, embed=embeddings.signature())
    data = {"chunks": chunks, "pages": pages, "emb": emb, "meta": get_meta(doc_id),
            "index": retrieval.VectorIndex(emb), "bm25": retrieval.BM25([f"{c['section']} {c['text']}" for c in chunks])}
    with _cache_lock:
        _cache[doc_id] = data
        while len(_cache) > CACHE_DOCS:
            _cache.pop(next(iter(_cache)))
    return data


def page_text(doc_id: str, page: int) -> str:
    data = load(doc_id)
    if not data:
        return ""
    p = data["pages"][page - 1]
    return "\n".join(e["text"] for e in p["elements"] if e["text"])


def page_image(doc_id: str, page: int) -> bytes | None:
    f = _dir(doc_id) / "pages" / f"{page}.png"
    return f.read_bytes() if f.exists() else None


def retrieve(question: str, doc_ids: list[str], k: int = 6) -> list[dict]:
    """Hybrid search over the given documents: dense vectors + BM25, merged by reciprocal-rank fusion."""
    docs = [(i, load(i)) for i in doc_ids]
    docs = [(i, d) for i, d in docs if d and len(d["chunks"])]
    if not docs:
        return []
    q = embeddings.embed([question], query=True)[0]
    cands = []  # (doc position, chunk index, dense cosine, bm25)
    for di, (_, d) in enumerate(docs):
        dense = dict(d["index"].search(q, k * 3))
        lex = d["bm25"].scores(question)
        for ci in set(dense) | {int(x) for x in np.argsort(-lex)[:k * 3] if lex[x] > 0}:
            cands.append((di, ci, dense[ci] if ci in dense else float(d["emb"][ci] @ q), float(lex[ci])))
    by_dense = sorted(range(len(cands)), key=lambda x: -cands[x][2])
    by_lex = [x for x in sorted(range(len(cands)), key=lambda x: -cands[x][3]) if cands[x][3] > 0]
    fused = retrieval.fuse([by_dense, by_lex])
    names = {i: d["meta"]["name"] for i, d in docs}
    out = []
    for x in sorted(fused, key=lambda x: -fused[x])[:k]:
        di, ci, dense_s, lex_s = cands[x]
        c = dict(docs[di][1]["chunks"][ci])
        c.update(score=embeddings.calibrate(dense_s), bm25=round(lex_s, 3), rrf=round(fused[x], 5), doc_name=names[c["doc_id"]])
        out.append(c)
    return out
