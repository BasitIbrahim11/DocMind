"""Document pipeline: upload, staged progress, parallel page workers, enrichment that waits for the model, embedding consistency."""
import json
import time

import numpy as np
import pymupdf
import pytest

from app import config, embeddings, llm, ocr, parser, store, visual
from conftest import REPORT, make_pdf


def _upload(client, name, data):
    return client.post("/api/documents", content=data, headers={"X-File-Name": name, "Content-Type": "application/octet-stream"})


# ------------------------------------------------------------------ upload

def test_upload_streams_the_raw_body_and_leaves_no_temp_files(client):
    r = _upload(client, "streamed.pdf", REPORT)
    assert r.status_code == 200 and r.json()["name"] == "streamed.pdf" and r.json()["size"] == len(REPORT)
    assert "owner" not in r.json() and not list(config.DATA_DIR.glob(".upload-*"))
    assert client.get(f"/api/documents/{r.json()['id']}").json()["status"] == "ready"


@pytest.mark.parametrize("name,data,code", [
    ("", REPORT, 400), ("x.exe", b"MZ" + b"0" * 20, 400), ("evil.pdf", b"<html>not a pdf</html>", 400), ("empty.pdf", b"", 400),
    ("tiny.pdf", b"%PD", 400)])
def test_upload_rejects_bad_files(client, name, data, code):
    assert _upload(client, name, data).status_code == code
    assert not list(config.DATA_DIR.glob(".upload-*"))


def test_oversized_uploads_are_refused_from_the_declared_length(client, monkeypatch):
    monkeypatch.setattr(config, "MAX_UPLOAD_MB", 1)
    big = REPORT + b"0" * 1_200_000
    assert _upload(client, "big.pdf", big).status_code == 413 and not list(config.DATA_DIR.glob(".upload-*"))
    # a client that lies about the length is still stopped while streaming
    r = client.post("/api/documents", content=iter([big[:700_000], big[700_000:]]), headers={"X-File-Name": "big.pdf"})
    assert r.status_code == 413 and not list(config.DATA_DIR.glob(".upload-*"))


def test_upload_names_are_reduced_to_a_basename(client):
    r = _upload(client, "..%2F..%2Fetc%2Fevil.pdf", REPORT)
    assert r.status_code == 200 and r.json()["name"] == "evil.pdf"
    assert (config.DATA_DIR / r.json()["id"] / "source.pdf").exists()


# ------------------------------------------------------------------ staged progress

def test_progress_is_real_and_monotonic(client, monkeypatch):
    seen = []
    real = store._set_meta
    monkeypatch.setattr(store, "_set_meta", lambda doc_id, **kw: (seen.append((kw.get("stage"), kw.get("progress"))), real(doc_id, **kw))[1])
    r = _upload(client, "p.pdf", REPORT)
    stages = [s for s, _ in seen if s]
    assert stages[0] == "Reading pages" and any(s.startswith("Reading pages 3/3") for s in stages)
    assert any(s.startswith("Embedding") for s in stages) and "Saving index" in stages and "Ready" in stages
    progress = [p for _, p in seen if p is not None]
    assert progress == sorted(progress) and progress[-1] == 1
    m = client.get(f"/api/documents/{r.json()['id']}").json()
    assert m["status"] == "ready" and m["indexed_seconds"] >= 0 and m["stats"]["indexed_pages"] == 3


# ------------------------------------------------------------------ enrichment waits for the model

def test_documents_are_usable_while_the_model_is_unavailable_and_enrich_later(client, monkeypatch):
    r = _upload(client, "wait.pdf", REPORT)
    m = client.get(f"/api/documents/{r.json()['id']}").json()
    assert m["status"] == "ready" and m["enriching"] is False and m["enrich_pending"] is True  # nothing is spinning

    def chat(prompt, system="", images=None, json_mode=False, max_tokens=1024):
        if "Summarize each page" in prompt:
            return json.dumps({"pages": [{"page": 1, "summary": "Revenue grew."}]})
        if "senior analyst" in prompt:
            return json.dumps({"document_type": "report", "summary": "A short AI summary.", "key_entities": [], "key_metrics": [], "topics": [], "key_findings": [],
                               "risks": [], "opportunities": [], "recommendations": [], "suggested_questions": []})
        return "{}"
    monkeypatch.setattr(llm, "available", lambda: True)
    monkeypatch.setattr(llm, "vision", lambda: True)
    monkeypatch.setattr(llm, "chat", chat)
    assert store.resume_enrichment() >= 1  # the watchdog does this the moment the model becomes available
    m = client.get(f"/api/documents/{r.json()['id']}").json()
    assert m["enrich_pending"] is False and m["enriching"] is False and m["stage"] == "Ready"
    assert client.get(f"/api/documents/{r.json()['id']}/overview").json()["summary_method"] == "ai"


def test_enrichment_gives_up_after_three_attempts(client, monkeypatch):
    r = _upload(client, "flaky.pdf", REPORT)
    doc_id = r.json()["id"]
    monkeypatch.setattr(llm, "available", lambda: True)
    monkeypatch.setattr(llm, "vision", lambda: True)
    monkeypatch.setattr(llm, "chat", lambda *a, **k: None)  # the model answers nothing
    runs = [store.resume_enrichment() for _ in range(5)]
    assert store.get_meta(doc_id)["enrich_attempts"] == 3 and runs[3:] == [0, 0]


def test_restart_keeps_interrupted_enrichment_pending(client):
    r = _upload(client, "restart.pdf", REPORT)
    store._set_meta(r.json()["id"], enriching=True, enrich_pending=False)
    store.recover()
    m = store.get_meta(r.json()["id"])
    assert m["enriching"] is False and m["enrich_pending"] is True and m["status"] == "ready"


# ------------------------------------------------------------------ parallel page workers

def test_worker_pool_gives_the_same_result_as_serial(tmp_path, monkeypatch):
    d = pymupdf.open()
    for i in range(5):
        p = d.new_page()
        p.insert_text((72, 80), f"Page {i + 1} heading", fontsize=18)
        p.insert_text((72, 120), f"Body text for page {i + 1}: revenue was ${100 + i} million.", fontsize=11)
    path = tmp_path / "d.pdf"
    d.save(path)
    monkeypatch.setattr(parser, "WORKERS", 1)
    serial = parser.parse_document(path, "x", tmp_path / "serial")
    monkeypatch.setattr(parser, "WORKERS", 2)
    ticks = []
    try:
        pooled = parser.parse_document(path, "x", tmp_path / "pooled", progress=lambda i, n: ticks.append((i, n)))
    finally:
        parser._reset_pool()
    strip = lambda r: [(p["page"], [(e["kind"], e["text"]) for e in p["elements"]]) for p in r["pages"]]  # noqa: E731
    assert strip(pooled) == strip(serial) and pooled["num_pages"] == 5
    assert [i for i, _ in ticks] == [1, 2, 3, 4, 5] and all(n == 5 for _, n in ticks)
    assert sorted(p.name for p in (tmp_path / "pooled").iterdir()) == sorted(p.name for p in (tmp_path / "serial").iterdir())


def test_a_dead_worker_pool_falls_back_to_in_process_parsing(tmp_path, monkeypatch):
    path = tmp_path / "f.pdf"
    path.write_bytes(make_pdf([["one"], ["two"], ["three"], ["four"]]))
    monkeypatch.setattr(parser, "WORKERS", 2)
    monkeypatch.setattr(parser, "_get_pool", lambda: (_ for _ in ()).throw(RuntimeError("cannot spawn")))
    out = parser.parse_document(path, "x", tmp_path / "pages")
    assert out["num_pages"] == 4 and [p["page"] for p in out["pages"]] == [1, 2, 3, 4]


def test_scanned_pages_are_ocred_in_workers(tmp_path, monkeypatch):
    pytest.importorskip("rapidocr_onnxruntime")
    src = pymupdf.open()
    page = src.new_page(width=420, height=200)
    page.insert_text((30, 90), "INVOICE INV-777 TOTAL 42.00", fontsize=22)
    pix = page.get_pixmap(dpi=150)
    scan = pymupdf.open()
    sp = scan.new_page(width=420, height=200)
    sp.insert_image(sp.rect, pixmap=pix)  # an image-only page: no text layer
    for _ in range(3):
        scan.new_page().insert_text((72, 80), "Plain text page with enough characters to count as text.", fontsize=11)
    path = tmp_path / "scan.pdf"
    scan.save(path)
    monkeypatch.setattr(parser, "WORKERS", 2)
    monkeypatch.setattr(config, "OCR_ENGINE", "rapidocr")
    try:
        out = parser.parse_document(path, "x", tmp_path / "pages")
    finally:
        parser._reset_pool()
    assert out["pages"][0]["method"] == "rapidocr" and "INV-777" in " ".join(e["text"] for e in out["pages"][0]["elements"])
    assert all(p["method"] == "text" for p in out["pages"][1:])


def test_ocr_policy_prefers_fast_ocr_and_escalates_low_confidence_pages(monkeypatch):
    monkeypatch.setattr(config, "OCR_ENGINE", "auto")
    monkeypatch.setattr(llm, "vision", lambda: True)
    monkeypatch.setattr(ocr, "_vlm", lambda png: "model transcription")
    assert ocr.finish(b"", ("clean text", 0.95)) == ("clean text", "rapidocr")
    assert ocr.finish(b"", ("garbled", 0.40)) == ("model transcription", "vlm")
    assert ocr.finish(b"", ("", 0.0)) == ("model transcription", "vlm")
    monkeypatch.setattr(config, "OCR_ENGINE", "rapidocr")
    assert ocr.finish(b"", ("garbled", 0.40)) == ("garbled", "rapidocr")
    monkeypatch.setattr(config, "OCR_ENGINE", "auto")
    monkeypatch.setattr(llm, "vision", lambda: False)  # no vision model: RapidOCR's text is all there is
    assert ocr.finish(b"", ("garbled", 0.40)) == ("garbled", "rapidocr") and ocr.finish(b"", None) == ("", "none")


# ------------------------------------------------------------------ embeddings and the vector space

class _FakeNeural:
    def encode(self, texts, normalize_embeddings=True, batch_size=64, show_progress_bar=False):
        rng = np.random.default_rng(abs(hash(texts[0])) % 2 ** 32)
        v = rng.standard_normal((len(texts), 384)).astype(np.float32)
        return v / np.linalg.norm(v, axis=1, keepdims=True)


@pytest.fixture()
def neural_arrives(monkeypatch):
    def arrive():
        monkeypatch.setattr(config, "EMBED_MODEL", "fake/neural")
        embeddings._st.update(model=_FakeNeural(), state="ready")
    yield arrive
    embeddings._st.update(model=None, state="unavailable")


def test_vectors_and_their_signature_always_agree(monkeypatch):
    texts = ["alpha", "beta", "gamma"]
    m, sig = embeddings.embed_signed(texts)
    assert sig == "hashing" and m.shape == (3, embeddings.DIM)
    monkeypatch.setattr(config, "EMBED_MODEL", "fake/neural")
    embeddings._st.update(model=_FakeNeural(), state="ready")
    try:
        ticks = []
        m, sig = embeddings.embed_signed(texts * 40, batch=50, progress=lambda i, n: ticks.append((i, n)))
        assert sig == "fake/neural" and m.shape == (120, 384) and ticks == [(50, 120), (100, 120), (120, 120)]
    finally:
        embeddings._st.update(model=None, state="unavailable")


def test_documents_indexed_before_the_embedder_arrived_are_rebuilt_transparently(client, neural_arrives):
    r = _upload(client, "early.pdf", REPORT)  # indexed with the hashing fallback (the neural model "hasn't arrived")
    doc_id = r.json()["id"]
    assert store.get_meta(doc_id)["embed"] == "hashing" and store.load(doc_id)["emb"].shape[1] == embeddings.DIM
    neural_arrives()
    data = store.load(doc_id)  # the cached hashing vectors must not be searched with a neural query
    assert data["emb"].shape[1] == 384 and data["sig"] == "fake/neural" and store.get_meta(doc_id)["embed"] == "fake/neural"
    assert store.retrieve("revenue 2023", [doc_id], 3)  # no dimension mismatch


# ------------------------------------------------------------------ figure analysis policy

def test_indexing_analyses_only_the_largest_figures_with_the_quick_prompt(monkeypatch):
    calls = []
    monkeypatch.setattr(visual, "analyze", lambda doc_id, src, fig, force=False, depth="full": (calls.append((fig["index"], depth)), {"summary": f"fig {fig['index']}"})[1])
    chunks = [{"kind": "figure", "page": 1, "text": f"cap {i}", "bbox": [0, 0, 100 + i * 10, 100 + i * 10], "fig_idx": i} for i in range(12)]
    chunks.append({"kind": "figure", "page": 1, "text": "icon", "bbox": [0, 0, 20, 20], "fig_idx": 99})  # decorative: ignored
    chunks.append({"kind": "text", "page": 1, "text": "body", "bbox": None})
    seen = []
    visual.enrich_chunks("d", "s.pdf", chunks, progress=lambda i, n: seen.append((i, n)))
    assert [i for i, _ in calls] == [11, 10, 9, 8, 7, 6, 5, 4] and {d for _, d in calls} == {"quick"}  # biggest first, at most 8
    assert chunks[11]["text"] == "fig 11" and chunks[0]["text"] == "cap 0" and chunks[12]["text"] == "icon" and seen[-1] == (8, 8)


def test_status_polling_never_blocks_on_the_model(client, monkeypatch):
    """Regression: /api/status used to hang while a model was loading, which made the UI say 'No model connected'."""
    monkeypatch.setattr(llm.engine, "_load_lock", __import__("threading").Lock())
    llm.engine._load_lock.acquire()  # a model load is in progress and holds the lock
    try:
        t = time.time()
        assert client.get("/api/status").status_code == 200 and time.time() - t < 2
    finally:
        llm.engine._load_lock.release()
