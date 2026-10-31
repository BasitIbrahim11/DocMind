"""Filesystem-backed document store + in-memory vector index."""
import json
import os
import re
import shutil
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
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


def create_from_file(filename: str, tmp_path, size: int, owner: int) -> dict:
    """Registers an upload that was streamed to `tmp_path` (moved into place without being read into memory)."""
    doc_id = uuid.uuid4().hex[:12]
    d = _dir(doc_id)
    d.mkdir(parents=True)
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else "pdf"
    os.replace(tmp_path, d / f"source.{ext}")
    meta = {"id": doc_id, "owner": owner, "name": filename, "status": "processing", "stage": "Queued", "progress": 0.0, "num_pages": 0,
            "size": size, "created": datetime.now(timezone.utc).isoformat(), "error": None, "source": f"source.{ext}",
            "enriching": False, "enrich_pending": False, "enrich_attempts": 0}
    _write_meta(doc_id, meta)
    return meta


def create(filename: str, content: bytes, owner: int) -> dict:
    tmp = config.DATA_DIR / f".upload-{uuid.uuid4().hex}"
    tmp.write_bytes(content)
    return create_from_file(filename, tmp, len(content), owner)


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
            _set_meta(m["id"], enriching=False, enrich_pending=True, stage="Ready")  # AI analysis resumes when the model is available


# Indexing runs on its own small pool (not the API's request threads): a burst of uploads queues up instead of starving
# the API, and CPU-heavy page work is bounded again by the parser's process pool.
_executor = ThreadPoolExecutor(max_workers=int(os.getenv("DOCMIND_INDEX_JOBS", "3")), thread_name_prefix="index")


def enqueue(doc_id: str):
    return _executor.submit(process, doc_id)


def process(doc_id: str):
    with llm.background():  # indexing never delays an interactive question
        if _index(doc_id):
            _enrich(doc_id)


def _index(doc_id: str) -> bool:
    """Parse → OCR → chunk → embed → save. The document is searchable (status "ready") as soon as this returns True; the
    slower AI analysis happens afterwards in _enrich. Progress is real: pages read, chunks embedded."""
    try:
        meta = get_meta(doc_id)
        d = _dir(doc_id)
        t0 = time.time()
        _set_meta(doc_id, stage="Reading pages", progress=0.02)
        res = parser.parse_document(d / meta["source"], doc_id, d / "pages",
                                    progress=lambda i, n: _set_meta(doc_id, progress=round(0.02 + i / n * 0.5, 3), num_pages=n, stage=f"Reading pages {i}/{n}"),
                                    ai_progress=lambda i, n: _set_meta(doc_id, stage=f"AI text recognition {i}/{n}"))
        chunks = parser.build_chunks(doc_id, res["pages"])
        texts = [f"{c['section']}\n{c['text']}" for c in chunks]
        _set_meta(doc_id, stage=f"Embedding 0/{len(texts)}", progress=0.55)
        emb, sig = embeddings.embed_signed(texts, progress=lambda i, n: _set_meta(doc_id, progress=round(0.55 + i / n * 0.4, 3), stage=f"Embedding {i}/{n}"))
        _set_meta(doc_id, stage="Saving index", progress=0.96)
        _persist(doc_id, pages=res["pages"], chunks=chunks, emb=emb)
        _set_meta(doc_id, status="ready", stage="Ready", progress=1, num_pages=res["num_pages"], embed=sig, enrich_pending=True,
                  indexed_seconds=round(time.time() - t0, 1),
                  stats={"chunks": len(chunks), "tables": sum(p["tables"] for p in res["pages"]),
                         "figures": sum(p["figures"] for p in res["pages"]), **_chunk_stats(chunks)}, bytes=_dir_bytes(d))
        st = get_meta(doc_id)["stats"]
        auth.log_event(meta["owner"], "indexed", f"{meta['name']} indexed", f"{res['num_pages']} page{'s' if res['num_pages'] != 1 else ''}, {st['figures']} figure{'s' if st['figures'] != 1 else ''}")
        if st["tables"]:
            auth.log_event(meta["owner"], "tables", "Tables extracted", f"Found {st['tables']} table{'s' if st['tables'] != 1 else ''}")
        return True
    except Exception as e:  # noqa
        _set_meta(doc_id, status="error", error=str(e))
        m = get_meta(doc_id)
        if m:
            auth.log_event(m["owner"], "error", "Processing failed", m["name"])
        return False


def _enrich(doc_id: str) -> None:
    """Figure analysis + AI overview. Skipped (and retried automatically later) when the model isn't available, so a missing,
    downloading or crashed model never leaves a document spinning."""
    m = get_meta(doc_id)
    if not m or m.get("status") != "ready":
        return
    if not llm.available():
        _set_meta(doc_id, enriching=False, enrich_pending=True, stage="Ready")
        return
    d = _dir(doc_id)
    _set_meta(doc_id, enriching=True, enrich_pending=False, enrich_attempts=m.get("enrich_attempts", 0) + 1, stage="AI analysis")
    try:
        data = load(doc_id)
        chunks = data["chunks"]
        visual.enrich_chunks(doc_id, m["source"], chunks,
                             progress=lambda i, n: _set_meta(doc_id, stage=f"AI analysis: figure {i}/{n}"))
        emb, sig = embeddings.embed_signed([f"{c['section']}\n{c['text']}" for c in chunks])
        _persist(doc_id, chunks=chunks, emb=emb)
        _set_meta(doc_id, embed=sig, stage="AI analysis: summary")
        from . import insights
        ov = insights.build(doc_id)
        auth.log_event(m["owner"], "summary", "Document summary generated", m["name"])
        figs = get_meta(doc_id)["stats"]["figures"]
        if figs:
            auth.log_event(m["owner"], "figures", "Charts and figures analysed", f"Found {figs} figure{'s' if figs != 1 else ''}")
        _set_meta(doc_id, enriching=False, enrich_pending=ov.get("summary_method") != "ai", stage="Ready", bytes=_dir_bytes(d))
    except Exception as e:
        print(f"[store] enrichment failed for {doc_id}: {type(e).__name__}: {e}", flush=True)
        _set_meta(doc_id, enriching=False, enrich_pending=True, stage="Ready")


_resume_lock = threading.Lock()


def resume_enrichment() -> int:
    """Runs the AI analysis for documents that were indexed while the model wasn't available. Returns how many were attempted."""
    if not llm.available() or not _resume_lock.acquire(blocking=False):
        return 0
    n = 0
    try:
        with llm.background():
            for m in list_docs():
                if m.get("status") == "ready" and m.get("enrich_pending") and not m.get("enriching") and m.get("enrich_attempts", 0) < 3:
                    if not llm.available():
                        break
                    _enrich(m["id"])
                    n += 1
    finally:
        _resume_lock.release()
    return n


def delete(doc_id: str):
    with _cache_lock:
        _cache.pop(doc_id, None)
    shutil.rmtree(_dir(doc_id), ignore_errors=True)


def load(doc_id: str) -> dict | None:
    sig = embeddings.signature()
    with _cache_lock:
        hit = _cache.get(doc_id)
        if hit and hit["sig"] == sig:
            return hit
        _cache.pop(doc_id, None)  # vectors from another embedding space must not be searched with this one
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
    if meta and chunks and (meta.get("embed") != sig or emb.shape[0] != len(chunks)):
        # embedding model changed since indexing (e.g. it finished downloading): rebuild vectors so retrieval stays consistent
        emb, sig = embeddings.embed_signed([f"{c['section']}\n{c['text']}" for c in chunks])
        _atomic_npy(d / "emb.npy", emb)
        _set_meta(doc_id, embed=sig)
    data = {"chunks": chunks, "pages": pages, "emb": emb, "meta": get_meta(doc_id), "sig": sig,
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
