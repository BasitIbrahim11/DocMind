"""Embeddings, BM25, FAISS/NumPy index and hybrid retrieval over indexed documents."""
import numpy as np

from app import embeddings, retrieval, store
from conftest import make_pdf


def test_bm25_prefers_documents_containing_rare_query_terms():
    bm = retrieval.BM25(["solar power programme approved", "revenue grew strongly in 2023", "the the the common words only"])
    s = bm.scores("solar power")
    assert int(np.argmax(s)) == 0 and s[1] == 0 and s[2] == 0


def test_reciprocal_rank_fusion_rewards_agreement():
    fused = retrieval.fuse([[3, 1, 2], [1, 3, 4]])
    assert sorted(fused, key=fused.get, reverse=True)[:2] == [3, 1] or sorted(fused, key=fused.get, reverse=True)[:2] == [1, 3]
    assert fused[4] < fused[1]


def test_vector_index_returns_nearest_neighbours():
    m = embeddings.embed(["solar energy", "quarterly revenue", "employee handbook"])
    idx = retrieval.VectorIndex(m)
    top = idx.search(embeddings.embed(["solar power plants"], query=True)[0], 2)
    assert top[0][0] == 0 and len(top) == 2 and idx.backend in ("faiss", "numpy")
    assert retrieval.VectorIndex(np.zeros((0, embeddings.DIM), np.float32)).search(m[0], 3) == []


def test_hybrid_retrieval_finds_the_right_page_across_documents(client):
    a = client.post("/api/documents", files={"file": ("a.pdf", make_pdf([["Solar power programme", "The board approved solar panels for every site."]]), "application/pdf")}).json()["id"]
    b = client.post("/api/documents", files={"file": ("b.pdf", make_pdf([["Employee handbook", "Vacation policy: 25 days per year."]]), "application/pdf")}).json()["id"]
    hits = store.retrieve("how many vacation days do employees get", [a, b], 3)
    assert hits and hits[0]["doc_id"] == b and hits[0]["doc_name"] == "b.pdf"
    hits = store.retrieve("solar panels", [a, b], 3)
    assert hits[0]["doc_id"] == a
    assert store.retrieve("anything", []) == []


def test_calibrated_scores_stay_in_unit_range():
    assert embeddings.calibrate(1.0) <= 1.0 + 1e-9 and embeddings.calibrate(-0.5) == 0.0
