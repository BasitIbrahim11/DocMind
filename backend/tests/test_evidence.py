"""Evidence locating: boxes come from the text layer or OCR lines, are checked against the page, and are never invented."""
from pathlib import Path

import pymupdf

from app import config, evidence, store

SAMPLES = Path(__file__).resolve().parents[2] / "samples"


def _text_in(doc_id: str, page: int, box) -> str:
    d = pymupdf.open(config.DATA_DIR / doc_id / store.get_meta(doc_id)["source"])
    try:
        return d[page - 1].get_text("text", clip=pymupdf.Rect(box)).lower()
    finally:
        d.close()


def test_a_quote_is_highlighted_where_it_is_printed(doc):
    m = evidence.locate(doc["id"], 1, "Revenue was $120 million in 2022 and $150 million in 2023")
    assert m and m["method"] == "text" and m["recall"] == 1.0
    covered = " ".join(_text_in(doc["id"], 1, b) for b in m["boxes"])
    for word in ("revenue", "$120", "$150", "2023"):
        assert word in covered
    assert "sustainability" not in covered  # the next sentence is not part of the highlight


def test_numbers_match_across_formatting(doc):
    for value in (110, 110.0, "$110.00"):
        m = evidence.locate_value(doc["id"], value, [2], near=["total"])
        assert m and "110.00" in _text_in(doc["id"], 2, m["boxes"][0]), value
    m = evidence.locate_value(doc["id"], "2024-03-05", [2])
    assert m and "2024-03-05" in _text_in(doc["id"], 2, m["boxes"][0])


def test_a_value_is_highlighted_on_its_own_line(doc):
    m = evidence.locate_value(doc["id"], 100, [2], near=["subtotal"])
    assert len(m["boxes"]) == 1 and _text_in(doc["id"], 2, m["boxes"][0]).strip() == "$100.00"


def test_text_that_is_not_on_the_page_gets_no_highlight(doc):
    assert evidence.locate(doc["id"], 1, "The company acquired a lunar mining subsidiary in Oslo") is None
    assert evidence.locate(doc["id"], 2, "Revenue was $120 million") is None  # real text, wrong page
    assert evidence.locate(doc["id"], 99, "Revenue") is None
    assert evidence.locate(doc["id"], 1, "   ") is None


def test_dates_are_found_in_the_format_the_page_uses(client):
    from conftest import make_pdf
    r = client.post("/api/documents", content=make_pdf([["Founded on March 3, 2015 in Lisbon."]]), headers={"X-File-Name": "d.pdf"})
    m = evidence.locate_value(r.json()["id"], "2015-03-03", [1])
    assert m and "march" in _text_in(r.json()["id"], 1, m["boxes"][0])


def test_generated_sentences_are_traced_to_the_passage_they_came_from(doc):
    out = evidence.attribute("Revenue reached $150 million in 2023. The weather was lovely in Paris.", [(doc["id"], 1), (doc["id"], 2)])
    assert len(out) == 1 and out[0]["page"] == 1 and "150" in _text_in(doc["id"], 1, out[0]["boxes"][0])
    assert evidence.attribute("Dinosaurs ruled the quiet green valleys of Mars.", [(doc["id"], 1)]) == []


def test_scanned_pages_use_the_detected_ocr_lines(client):
    r = client.post("/api/documents", content=(SAMPLES / "invoice_scan.png").read_bytes(), headers={"X-File-Name": "scan.png"})
    doc_id = r.json()["id"]
    m = evidence.locate(doc_id, 1, "Invoice No: INV-2041")
    assert m and m["method"] == "ocr" and m["boxes"]
    page = store.load(doc_id)["pages"][0]
    for x0, y0, x1, y1 in m["boxes"]:
        assert 0 <= x0 < x1 <= page["width"] + 1 and 0 <= y0 < y1 <= page["height"] + 1
    assert (config.DATA_DIR / doc_id / "pages" / "1.ocr.json").exists()  # saved while indexing
    assert evidence.locate(doc_id, 1, "quarterly solar farm revenue") is None


def test_sources_keep_the_citation_but_never_fake_a_highlight(doc):
    hit = {"doc_id": doc["id"], "doc_name": "report.pdf", "page": 1, "kind": "text", "text": "Revenue was $120 million", "relevance": 0.9, "score": 0.9, "bbox": None}
    good = evidence.build_sources([hit], "x", [{"page": 1, "quote": "Revenue was $120 million in 2022"}])
    assert good[0]["boxes"] and good[0]["locate"] == "quote" and good[0]["quote"] == "Revenue was $120 million in 2022"
    bad = evidence.build_sources([hit], "Nothing matches here at all", [{"page": 1, "quote": "invented words that are not printed anywhere"}])
    assert bad[0]["boxes"] == [] and bad[0]["locate"] is None and bad[0]["page"] == 1
    fallback = evidence.build_sources([hit], "Revenue was $120 million in 2022 and $150 million in 2023.", [])
    assert fallback[0]["locate"] == "match" and fallback[0]["boxes"]


def test_extracted_fields_and_table_rows_get_their_own_evidence(client):
    from app import extract
    r = client.post("/api/documents", content=(SAMPLES / "invoice_scan.png").read_bytes(), headers={"X-File-Name": "inv.png"})
    doc_id = r.json()["id"]
    res = extract.extract(doc_id, mode="invoice")
    ev = res["evidence"]
    assert {"invoice_number", "invoice_date", "total_amount"} <= set(ev)
    assert ev["total_amount"]["boxes"] and ev["total_amount"]["method"] == "ocr"
    assert all(k.split(".")[0] in res["data"] for k in ev)  # evidence exists only for extracted fields
