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
        calls.append({"prompt": prompt, "system": system, "images": len(images or []), "json": json_mode, "max_tokens": max_tokens})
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
        if "executive summary" in p:
            return ("Acme grew revenue 25% to $150 million in 2023. The board approved a solar programme." if "at most 60 words" in p else
                    "## Overview\nRevenue was $120 million in 2022 and $150 million in 2023 (p.1).\n## Key findings\n- The board approved a new sustainability programme focused on solar power (p.1).")
        if "Reply as JSON" in p and "answerable" in p:
            return json.dumps({"answerable": True, "answer": "Revenue was $150 million in 2023.", "expression": None, "pages": [1]})
        if "basis" in p:
            return json.dumps({"answer": "Revenue grew from $120 million to $150 million, about 25%.", "basis": "inferred",
                               "expression": "(150-120)/120*100", "pages": [1],
                               "evidence": [{"doc": "report.pdf", "page": 1, "quote": "Revenue was $120 million in 2022 and $150 million in 2023"},
                                            {"doc": "report.pdf", "page": 1, "quote": "a quote the model made up that is not printed anywhere"}],
                               "follow_ups": ["What drove the growth?", "Any risks?", "Next steps?"],
                               "reasoning_steps": ["Compared 2022 and 2023"]})
        if "comparison" in p:
            return json.dumps({"answer": "B raises 2023 revenue.", "reasoning_steps": ["diffed"], "comparison": [{"aspect": "Revenue", "a": "150", "b": "175", "verdict": "B higher", "a_page": 1,
                                                                                                        "a_quote": "Revenue was $120 million in 2022 and $150 million in 2023", "b_page": 1, "b_quote": "this sentence is not in B"}],
                               "evidence": [{"doc": "A", "page": 1, "quote": "board approved a new sustainability programme"}], "follow_ups": []})
        if "Question about this figure" in p:
            return json.dumps({"reasoning": ["read axis"], "answer": "Bars rise every year."})
        if "this figure from a document" in p:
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


# ------------------------------------------------------------------ answer length, evidence, summary and analysis depth

def test_answer_length_changes_the_instruction_and_the_budget(client, doc, fake_model):
    seen = {}
    for length in ("short", "balanced", "detailed"):
        r = client.post("/api/ask", json={"question": "How much did revenue grow?", "doc_ids": [doc["id"]], "length": length}).json()
        seen[length] = (fake_model[-1]["system"], fake_model[-1]["max_tokens"], fake_model[-1]["prompt"], r["length"])
    assert "at most two sentences" in seen["short"][0] and "250-450 words" in seen["detailed"][0] and "about 60-130 words" in seen["balanced"][0]
    assert seen["short"][1] < seen["balanced"][1] < seen["detailed"][1]
    assert '"reasoning_steps"' in seen["detailed"][2] and '"reasoning_steps"' not in seen["short"][2]  # detailed answers show their reasoning
    assert [v[3] for v in seen.values()] == ["short", "balanced", "detailed"]


def test_answer_length_defaults_to_the_saved_preference(client, doc, fake_model):
    client.put("/api/prefs", json={"answer_length": "short"})
    client.post("/api/ask", json={"question": "How much did revenue grow?", "doc_ids": [doc["id"]]})
    assert "at most two sentences" in fake_model[-1]["system"]
    assert client.post("/api/ask", json={"question": "x?", "doc_ids": [doc["id"]], "length": "huge"}).status_code == 422


def test_citations_carry_real_boxes_and_drop_invented_quotes(client, doc, fake_model):
    from test_evidence import _text_in
    r = client.post("/api/ask", json={"question": "How much did revenue grow?", "doc_ids": [doc["id"]]}).json()
    s = r["sources"][0]
    assert s["page"] == 1 and s["locate"] == "quote" and s["doc_id"] == doc["id"] and "bbox" not in s
    assert len(s["boxes"]) == 1 and "$150 million" in _text_in(doc["id"], 1, s["boxes"][0])  # only the real quote was highlighted


def test_a_refusal_has_no_citations(client, doc):
    r = client.post("/api/ask", json={"question": "zebra quantum submarine", "doc_ids": [doc["id"]]}).json()
    assert r["mode"] == "refusal" and r["sources"] == []


def test_comparison_rows_link_each_side_to_its_own_page_when_the_quote_is_real(client, doc, fake_model):
    from conftest import REPORT
    b = client.post("/api/documents", content=REPORT, headers={"X-File-Name": "report-b.pdf"}).json()["id"]
    r = client.post("/api/compare/ask", json={"a": doc["id"], "b": b, "question": "What differs?"}).json()
    row = r["comparison"][0]
    assert row["a_evidence"]["side"] == "A" and row["a_evidence"]["boxes"] and row["b_evidence"] is None  # B's quote is not on its page
    assert {s["side"] for s in r["sources"]} == {"A", "B"} and any(s["boxes"] for s in r["sources"] if s["side"] == "A")


def test_compare_diff_lines_have_boxes_where_they_can_be_pinned_down(client):
    from conftest import make_pdf
    a = client.post("/api/documents", content=make_pdf([["Annual Report", "Revenue was 120 million dollars", "Offices in Lisbon and Porto"]]), headers={"X-File-Name": "a.pdf"}).json()["id"]
    b = client.post("/api/documents", content=make_pdf([["Annual Report", "Revenue was 150 million dollars", "Offices in Lisbon and Porto"]]), headers={"X-File-Name": "b.pdf"}).json()["id"]
    p = client.post("/api/compare", json={"a": a, "b": b}).json()["pages"][0]
    assert p["removed"] == ["Revenue was 120 million dollars"] and p["added"] == ["Revenue was 150 million dollars"]
    assert len(p["removed_boxes"][0]) == 1 and len(p["added_boxes"][0]) == 1
    assert any("Lisbon" in c["text"] and c["a_boxes"] and c["b_boxes"] for c in p["common"])  # similarities are located in both documents


def test_summary_length_is_honoured_and_each_sentence_is_traced(client, doc, fake_model):
    short = client.get(f"/api/documents/{doc['id']}/summary?length=short").json()
    detailed = client.get(f"/api/documents/{doc['id']}/summary?length=detailed").json()
    assert short["method"] == detailed["method"] == "ai" and short["words"] < detailed["words"]
    assert "at most 60 words" in [c for c in fake_model if "executive summary" in c["prompt"]][0]["prompt"]
    assert all(e["boxes"] and e["page"] == 1 for e in detailed["evidence"]) and detailed["evidence"]
    assert client.get(f"/api/documents/{doc['id']}/summary?length=balanced").json()["summary"] == "Acme grew revenue 25%."  # balanced is the overview's own summary


def test_summary_without_a_model_is_extractive_and_scales_with_length(client, doc):
    s = client.get(f"/api/documents/{doc['id']}/summary?length=short").json()
    d = client.get(f"/api/documents/{doc['id']}/summary?length=detailed").json()
    assert s["method"] == d["method"] == "extractive" and 0 < s["words"] < d["words"]


def test_figure_analysis_depth_selects_the_prompt_and_is_recorded(client, fake_model):
    import pymupdf
    d = pymupdf.open(); p = d.new_page()
    for i, h in enumerate([40, 60, 90, 120, 150]):
        p.draw_rect(pymupdf.Rect(100 + i * 50, 300 - h, 130 + i * 50, 300), fill=(0.2, 0.4, 0.9))
    p.draw_line((90, 300), (370, 300)); p.insert_text((72, 340), "Figure 1: Revenue grew every year.", fontsize=9)
    doc_id = client.post("/api/documents", content=d.tobytes(), headers={"X-File-Name": "depth.pdf"}).json()["id"]
    got = {}
    for depth in ("short", "balanced", "detailed"):
        r = client.post(f"/api/documents/{doc_id}/visuals/1/0/analyze", json={"depth": depth}).json()
        call = [c for c in fake_model if "this figure" in c["prompt"]][-1]
        got[depth] = (r["depth"], call["max_tokens"], call["prompt"])
    assert [v[0] for v in got.values()] == ["short", "balanced", "detailed"]
    assert got["short"][1] < got["balanced"][1] < got["detailed"][1]
    assert "max 2 sentences" in got["short"][2] and "3-4 sentences" in got["balanced"][2] and "Reason step by step" in got["detailed"][2]
    assert client.post(f"/api/documents/{doc_id}/visuals/1/0/analyze", json={"depth": "deep"}).status_code == 422


def test_an_answer_outside_the_asked_length_is_rewritten_once(client, doc, monkeypatch):
    """A model that answers every question in one line is told how many words it wrote and asked to rewrite it."""
    seen = []
    long = " ".join(["Revenue grew from $120 million in 2022 to $150 million in 2023, driven by new solar sites."] * 4)

    def chat(prompt, system="", images=None, json_mode=False, max_tokens=1024):
        if "Question: How much" not in prompt:
            return "{}"  # the overview the reasoning prompt is built from
        seen.append(prompt)
        again = "previous reply" in prompt
        return json.dumps({"answer": long if again else "Revenue was $150 million.", "basis": "stated", "expression": None, "pages": [1],
                           "evidence": [], "reasoning_steps": ["a"]})
    monkeypatch.setattr(llm, "available", lambda: True)
    monkeypatch.setattr(llm, "vision", lambda: True)
    monkeypatch.setattr(llm, "chat", chat)
    detailed = client.post("/api/ask", json={"question": "How much was revenue?", "doc_ids": [doc["id"]], "length": "detailed"}).json()
    assert len(seen) == 2 and "needs at least 200 words" in seen[1] and len(detailed["answer"].split()) > 60  # the rewrite replaced the one-liner
    seen.clear()
    short = client.post("/api/ask", json={"question": "How much was revenue?", "doc_ids": [doc["id"]], "length": "short"}).json()
    assert len(seen) == 1 and short["answer"] == "Revenue was $150 million."  # already short: no second call


def test_a_rewrite_that_is_no_closer_is_discarded(client, doc, monkeypatch):
    seen = []

    def chat(prompt, system="", images=None, json_mode=False, max_tokens=1024):
        if "Question: How much" not in prompt:
            return "{}"
        seen.append(prompt)
        return json.dumps({"answer": "Revenue was $150 million." if "previous reply" not in prompt else "Still short.", "basis": "stated", "pages": [1], "evidence": []})
    monkeypatch.setattr(llm, "available", lambda: True)
    monkeypatch.setattr(llm, "vision", lambda: True)
    monkeypatch.setattr(llm, "chat", chat)
    r = client.post("/api/ask", json={"question": "How much was revenue?", "doc_ids": [doc["id"]], "length": "detailed"}).json()
    assert len(seen) == 2 and r["answer"] == "Revenue was $150 million."  # the closer (original) wins


def test_summary_evidence_includes_figures_that_are_really_printed(client, doc, monkeypatch):
    monkeypatch.setattr(llm, "available", lambda: True)
    monkeypatch.setattr(llm, "chat", lambda *a, **k: "Acme grew sharply. Revenue reached $150 million in 2023 and was $999 million on Mars.")
    s = client.get(f"/api/documents/{doc['id']}/summary?length=short").json()
    figs = [e for e in s["evidence"] if e["kind"] == "figure"]
    assert [e["label"] for e in figs] == ["$150 million"] and figs[0]["page"] == 1 and figs[0]["boxes"]  # the invented $999 million has none
