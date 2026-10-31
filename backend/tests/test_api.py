"""API behaviour end to end (extractive mode), upload validation, rate limits, search, reports."""
import time

from app import config
from conftest import REPORT, make_pdf


def test_pipeline_extracts_text_tables_and_answers_without_a_model(client, doc):
    assert doc["num_pages"] == 3 and doc["stats"]["indexed_pages"] == 3
    r = client.post("/api/ask", json={"question": "What was the revenue in 2023?", "doc_ids": [doc["id"]]}).json()
    assert "150" in r["answer"] and r["sources"][0]["page"] == 1 and r["mode"] == "extractive"
    refusal = client.post("/api/ask", json={"question": "Who is the CEO of the moon base?", "doc_ids": [doc["id"]]}).json()
    assert refusal["mode"] == "refusal" and "do not contain enough information" in refusal["answer"]


def test_upload_rejects_files_whose_content_does_not_match_the_extension(client):
    assert client.post("/api/documents", files={"file": ("evil.pdf", b"<html>not a pdf</html>", "application/pdf")}).status_code == 400
    assert client.post("/api/documents", files={"file": ("x.exe", b"MZ", "application/octet-stream")}).status_code == 400
    assert client.post("/api/documents", files={"file": ("empty.pdf", b"", "application/pdf")}).status_code == 400


def test_search_ranks_the_matching_passage_and_respects_scope(client, doc):
    res = client.post("/api/search", json={"query": "sustainability programme solar"}).json()
    assert res["searched"] == 1 and res["results"][0]["page"] == 1 and "solar" in res["results"][0]["terms"]
    assert 0 < res["results"][0]["relevance"] <= 1
    assert client.post("/api/search", json={"query": "solar", "doc_ids": ["000000000000"]}).json() == {"query": "solar", "results": [], "searched": 0}
    assert client.post("/api/search", json={"query": ""}).status_code == 422


def test_search_never_returns_other_users_documents(client, doc, other_client):
    assert other_client.post("/api/search", json={"query": "solar", "doc_ids": [doc["id"]]}).json()["results"] == []


def test_markdown_report_contains_the_overview(client, doc):
    r = client.get(f"/api/documents/{doc['id']}/report")
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/markdown") and "attachment" in r.headers["content-disposition"]
    assert r.text.startswith("# report.pdf") and "## Page by page" in r.text and "Executive summary" in r.text


def test_page_images_and_info(client, doc):
    img = client.get(f"/api/documents/{doc['id']}/pages/1/image")
    assert img.status_code == 200 and img.content[:4] == b"\x89PNG" and "max-age" in img.headers["cache-control"]
    assert client.get(f"/api/documents/{doc['id']}/pages/9").status_code == 404
    info = client.get(f"/api/documents/{doc['id']}/pages/1").json()
    assert info["width"] > 0 and info["elements"]


def test_compare_aligns_pages_and_finds_changes(client, doc):
    changed = make_pdf([["Acme Corp Annual Report", "Revenue Overview", "Revenue was $120 million in 2022 and $175 million in 2023, showing strong growth."]])
    b = client.post("/api/documents", files={"file": ("v2.pdf", changed, "application/pdf")}).json()["id"]
    res = client.post("/api/compare", json={"a": doc["id"], "b": b}).json()
    assert 0 < res["similarity"] < 1 and res["changed_pages"] >= 1
    page = next(p for p in res["pages"] if p["a_page"] == 1)
    assert any("150" in x for x in page["removed"]) and any("175" in x for x in page["added"])
    assert client.post("/api/compare/ask", json={"a": doc["id"], "b": b, "question": "What differs on revenue?"}).json()["mode"] == "extractive"


def test_ai_endpoints_are_rate_limited_per_user(client, doc):
    codes = [client.post("/api/extract", json={"doc_id": doc["id"], "pages": [2]}).status_code for _ in range(14)]
    assert codes[:12] == [200] * 12 and codes[12] == 429
    assert client.post("/api/extract", json={"doc_id": doc["id"]}).headers["retry-after"].isdigit()


def test_status_reports_model_and_engines(client):
    s = client.get("/api/status").json()
    assert s["llm"]["available"] is False and s["vector_backend"] in ("faiss", "numpy") and s["embeddings"] == "hashing"


def test_unhandled_errors_do_not_leak_details(app, client, monkeypatch):
    from fastapi.testclient import TestClient
    from app import store
    monkeypatch.setattr(store, "list_docs", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("secret internal path /etc/passwd")))
    r = TestClient(app, raise_server_exceptions=False, cookies=client.cookies).get("/api/documents")
    assert r.status_code == 500 and "passwd" not in r.text and "ref " in r.json()["detail"]


def test_security_headers_and_docs_path(client):
    r = client.get("/api/health")
    assert r.headers["x-content-type-options"] == "nosniff" and r.headers["x-frame-options"] == "DENY" and "server-timing" in r.headers
    assert client.get("/api/docs").status_code == 200 and config.API_DOCS


def test_documents_are_indexed_in_the_background_with_progress(client):
    r = client.post("/api/documents", files={"file": ("p.pdf", REPORT, "application/pdf")}).json()
    assert r["status"] in ("processing", "ready")
    for _ in range(50):
        if client.get(f"/api/documents/{r['id']}").json()["status"] == "ready":
            break
        time.sleep(0.1)
    assert client.get(f"/api/documents/{r['id']}").json()["status"] == "ready"


def test_legacy_ollama_endpoint_is_migrated_away_but_other_settings_survive(tmp_path, monkeypatch):
    import json
    from app import config, settings
    f = tmp_path / "settings.json"
    f.write_text(json.dumps({"LLM_BASE_URL": "http://localhost:11434/v1", "LLM_MODEL": "qwen3-vl:4b-instruct", "MAX_UPLOAD_MB": 55}))
    monkeypatch.setattr(settings, "_FILE", f)
    monkeypatch.setattr(config, "MAX_UPLOAD_MB", 100)
    monkeypatch.setattr(config, "LLM_BASE_URL", "")
    settings.load()
    assert config.LLM_BASE_URL == "" and config.MAX_UPLOAD_MB == 55
    assert json.loads(f.read_text()) == {"MAX_UPLOAD_MB": 55}
    assert json.loads((tmp_path / "settings.v1.json").read_text())["LLM_MODEL"] == "qwen3-vl:4b-instruct"  # original kept
    f.write_text(json.dumps({"LLM_BASE_URL": "https://llm.internal.example/v1"}))
    settings.load()
    assert config.LLM_BASE_URL == "https://llm.internal.example/v1"  # a deliberately configured server is respected


def test_every_landing_page_offered_in_settings_is_accepted(client):
    for page in ("dashboard", "documents", "search", "insights", "ask", "visuals", "extract", "compare", "verify", "timeline", "privacy"):
        assert client.put("/api/prefs", json={"landing": page}).json()["landing"] == page
    assert client.put("/api/prefs", json={"landing": "nonsense"}).json()["landing"] == "dashboard"
