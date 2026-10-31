"""Every model-backed code path, exercised with a fake model that returns the JSON the prompts ask for.
This verifies prompt → parse → post-processing integration without needing GPU weights."""
import json

import pytest

from app import llm, store, visual


@pytest.fixture()
def fake_model(monkeypatch):
    """Replies by recognising which prompt it was given; records every call."""
    calls = []

    def chat(prompt, system="", images=None, json_mode=False, max_tokens=1024):
        calls.append({"prompt": prompt, "system": system, "images": len(images or []), "json": json_mode})
        p = prompt
        if "Summarize each page in one sentence" in p:
            return json.dumps({"pages": [{"page": 1, "summary": "Revenue grew."}, {"page": 2, "summary": "An invoice."}]})
        if "You are a senior analyst" in p:
            return json.dumps({"reasoning": ["read pages"], "document_type": "financial report", "summary": "Acme grew revenue 25%.",
                               "key_entities": ["Acme"], "key_metrics": [{"name": "Revenue 2023", "value": "$150 million", "page": 1}],
                               "topics": ["revenue"], "key_findings": ["Revenue up"], "risks": ["Concentration"], "opportunities": ["Solar"],
                               "recommendations": ["Invest"], "suggested_questions": ["Why did revenue grow?"]})
        if "Extract invoice data" in p or "Extract exactly these fields" in p:
            return json.dumps({"reasoning": ["found totals"], "document_type": "invoice", "field_confidence": {"total_amount": 0.97},
                               "field_pages": {"total_amount": 2}, "issues": [],
                               "data": {"invoice_number": "INV-2041", "vendor_name": "Globex Ltd", "invoice_date": "March 5, 2024", "currency": "USD",
                                        "subtotal": "100.00", "tax": "10.00", "total_amount": "$110.00", "line_items": []}})
        if "Reply as JSON" in p and "answerable" in p:
            return json.dumps({"answerable": True, "answer": "Revenue was $150 million in 2023.", "expression": None, "pages": [1]})
        if "basis" in p:
            return json.dumps({"answer": "Revenue grew from $120 million to $150 million, about 25%.", "basis": "inferred",
                               "expression": "(150-120)/120*100", "pages": [1], "follow_ups": ["What drove the growth?", "Any risks?", "Next steps?"],
                               "reasoning_steps": ["Compared 2022 and 2023"]})
        if "comparison" in p:
            return json.dumps({"answer": "B raises 2023 revenue.", "reasoning_steps": ["diffed"], "comparison": [{"aspect": "Revenue", "a": "150", "b": "175", "verdict": "B higher"}], "follow_ups": []})
        if "Question about this figure" in p:
            return json.dumps({"reasoning": ["read axis"], "answer": "Bars rise every year."})
        if "Analyze this figure" in p:
            return json.dumps({"reasoning": ["axes"], "type": "bar chart", "title": "Revenue", "description": "Yearly revenue", "series": [{"name": "Revenue", "points": [{"label": "2023", "value": 150}]}],
                               "trend": "up", "key_insights": ["Growth"], "anomalies": [], "relevance": "Core metric"})
        if "personal data in this page" in p:
            return json.dumps({"names": ["Jane Doe"], "addresses": []})
        return "{}"

    monkeypatch.setattr(llm, "available", lambda: True)
    monkeypatch.setattr(llm, "vision", lambda: True)
    monkeypatch.setattr(llm, "chat", chat)
    return calls


def test_insights_use_model_output(client, doc, fake_model):
    ov = client.get(f"/api/documents/{doc['id']}/overview?refresh=true").json()
    assert ov["summary_method"] == "ai" and ov["document_type"] == "financial report" and ov["key_metrics"][0]["value"] == "$150 million"
    assert ov["page_summaries"]["1"] == "Revenue grew." and ov["risks"] == ["Concentration"] and ov["suggested_questions"] == ["Why did revenue grow?"]


def test_whole_document_reasoning_computes_with_the_safe_calculator(client, doc, fake_model):
    r = client.post("/api/ask", json={"question": "How much did revenue grow?", "doc_ids": [doc["id"]]}).json()
    assert r["basis"] == "inferred" and r["calculation"]["result"] == 25.0 and "Computed:" in r["answer"]
    assert r["follow_ups"] == ["What drove the growth?", "Any risks?", "Next steps?"] and r["mode"] == "vlm"
    assert fake_model[-1]["images"] >= 1  # page images accompany the evidence


def test_extraction_normalises_model_output_and_validates(client, doc, fake_model):
    r = client.post("/api/extract", json={"doc_id": doc["id"], "pages": [2]}).json()
    assert r["method"] == "llm" and r["data"]["total_amount"] == 110.0 and r["data"]["invoice_date"] == "2024-03-05" and r["valid"]
    assert r["field_confidence"]["total_amount"] == 0.97 and r["document_type"] == "invoice"


def test_comparison_question_returns_a_structured_table(client, doc, fake_model):
    r = client.post("/api/compare/ask", json={"a": doc["id"], "b": doc["id"], "question": "What differs?"}).json()
    assert r["answer"] == "B raises 2023 revenue." and r["comparison"][0]["verdict"] == "B higher" and r["mode"] in ("vlm", "llm")


def test_privacy_scan_adds_model_found_names_only_when_present_in_the_text(client, doc, fake_model, monkeypatch):
    res = client.post(f"/api/documents/{doc['id']}/privacy/scan").json()
    assert res["model_assisted"] is True
    assert all(i["kind"] != "person_name" for i in res["items"])  # "Jane Doe" isn't literally on the page: invented values are dropped


def test_figure_analysis_and_questions(client, fake_model):
    import pymupdf
    d = pymupdf.open(); p = d.new_page()
    p.insert_text((72, 60), "Revenue by year", fontsize=14)
    for i, h in enumerate([40, 60, 90, 120, 150]):
        p.draw_rect(pymupdf.Rect(100 + i * 50, 300 - h, 130 + i * 50, 300), fill=(0.2, 0.4, 0.9))
    p.draw_line((90, 300), (370, 300)); p.insert_text((72, 340), "Figure 1: Revenue grew every year.", fontsize=9)
    r = client.post("/api/documents", content=d.tobytes(), headers={"X-File-Name": "chart.pdf"}).json()
    figs = client.get(f"/api/documents/{r['id']}/visuals").json()
    assert len(figs) == 1 and figs[0]["page"] == 1
    a = client.post(f"/api/documents/{r['id']}/visuals/1/0/analyze").json()
    assert a["method"] == "vlm" and a["type"] == "bar chart" and "bar chart" in a["summary"]
    q = client.post(f"/api/documents/{r['id']}/visuals/1/0/ask", json={"question": "What is the trend?"}).json()
    assert q["answer"] == "Bars rise every year." and q["mode"] == "vlm"
    assert store.load(r["id"]) and visual.cached(r["id"], 1, 0)["method"] == "vlm"


def test_no_model_means_every_path_degrades_instead_of_failing(client, doc):
    assert llm.available() is False
    assert client.get(f"/api/documents/{doc['id']}/overview").json()["summary_method"] == "extractive"
    assert client.post("/api/ask", json={"question": "revenue 2023", "doc_ids": [doc["id"]]}).status_code == 200


def test_bare_numbers_are_not_shown_as_calculations():
    from app import qa
    assert [qa._is_calculation(e) for e in ("120", "-5", "(150-120)/120*100", "3 * 4", "(2+3)*4")] == [False, False, True, True, True]


def test_figure_crop_includes_value_labels_printed_outside_the_drawing(tmp_path):
    """Regression: the label above the tallest bar was cut off, so the model misread the last value."""
    import pymupdf
    from app import config, visual
    d = pymupdf.open(); p = d.new_page()
    for i, h in enumerate([40, 80, 150]):
        p.draw_rect(pymupdf.Rect(100 + i * 50, 300 - h, 130 + i * 50, 300), fill=(0.2, 0.4, 0.9))
    p.insert_text((204, 142), "150", fontsize=9)  # just above the tallest bar, outside the drawings' bounding box
    (config.DATA_DIR / "cropdoc").mkdir(exist_ok=True)
    d.save(config.DATA_DIR / "cropdoc" / "s.pdf")
    png = visual.crop_png("cropdoc", "s.pdf", 1, [100, 150, 230, 300], dpi=72)
    tight = pymupdf.open(config.DATA_DIR / "cropdoc" / "s.pdf")[0].get_pixmap(dpi=72, clip=pymupdf.Rect(94, 144, 236, 306))
    assert pymupdf.Pixmap(png).height > tight.height  # the crop grew upward to take the label in


def test_model_remarks_are_warnings_and_never_make_an_extraction_invalid(client, doc, fake_model, monkeypatch):
    base = llm.chat

    def chat(prompt, *a, **k):
        out = base(prompt, *a, **k)
        if "Extract invoice data" in prompt:
            d = json.loads(out)
            d["issues"] = ["Document is marked as a sample.", "No contact details provided."]
            return json.dumps(d)
        return out
    monkeypatch.setattr(llm, "chat", chat)
    r = client.post("/api/extract", json={"doc_id": doc["id"], "pages": [2]}).json()
    assert r["valid"] is True and r["errors"] == [] and r["warnings"] == ["Document is marked as a sample.", "No contact details provided."]
    bad = json.loads(base("Extract invoice data"))
    bad["data"]["total_amount"] = "$999.00"  # arithmetic is still checked deterministically
    monkeypatch.setattr(llm, "chat", lambda *a, **k: json.dumps(bad))
    r = client.post("/api/extract", json={"doc_id": doc["id"], "pages": [2]}).json()
    assert r["valid"] is False and r["errors"] == ["subtotal + tax does not equal total_amount"]
