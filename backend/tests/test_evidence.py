"""Evidence locating: boxes come from the text layer or OCR lines, are checked against the page, and are never invented."""
import json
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


# ---------------------------------------------------------------- geometry: boxes must land where the viewer draws the page

def _upload(client, data: bytes, name: str) -> str:
    r = client.post("/api/documents", content=data, headers={"X-File-Name": name})
    assert r.status_code == 200, r.text
    return r.json()["id"]


def _pdf(lines, rotation=0, cropbox=None) -> bytes:
    d = pymupdf.open()
    p = d.new_page()
    for i, (x, y, t) in enumerate(lines):
        p.insert_text((x, y), t, fontsize=12)
    if cropbox:
        p.set_cropbox(pymupdf.Rect(*cropbox))
    p.set_rotation(rotation)
    return d.tobytes()


def test_boxes_follow_the_page_as_it_is_displayed_when_the_pdf_is_rotated(client):
    lines = [(60, 80, "Quarterly revenue improved"), (60, 200, "Capacity payments reached 15.4 million")]
    unrotated = None
    for rot in (0, 90, 180, 270):
        doc_id = _upload(client, _pdf(lines, rot), f"rot{rot}.pdf")
        page = store.load(doc_id)["pages"][0]
        m = evidence.locate(doc_id, 1, "Capacity payments reached 15.4 million")
        assert m and len(m["boxes"]) == 1, rot
        x0, y0, x1, y1 = m["boxes"][0]
        assert 0 <= x0 < x1 <= page["width"] and 0 <= y0 < y1 <= page["height"], (rot, m["boxes"], page["width"], page["height"])
        if rot == 0:
            unrotated, (W, H) = m["boxes"][0], (page["width"], page["height"])
            continue
        ux0, uy0, ux1, uy1 = unrotated  # the same line, turned the way the page was turned (clockwise quarter turns)
        want = {90: [H - uy1, ux0, H - uy0, ux1], 180: [W - ux1, H - uy1, W - ux0, H - uy0], 270: [uy0, W - ux1, uy1, W - ux0]}[rot]
        assert all(abs(a - b) < 1.0 for a, b in zip(m["boxes"][0], want)), (rot, m["boxes"][0], want)
        # and what is rendered under the box really is that text: the displayed page has ink there, its mirror image does not
        d = pymupdf.open(config.DATA_DIR / doc_id / store.get_meta(doc_id)["source"])
        pix = d[0].get_pixmap(dpi=72, clip=pymupdf.Rect(m["boxes"][0]))
        d.close()
        assert sum(1 for v in pix.samples if v < 128) > 20, rot


def test_layout_boxes_of_a_rotated_page_use_the_displayed_page_too(client):
    doc_id = _upload(client, _pdf([(60, 80, "Annual Report Heading"), (60, 300, "Body text of the report goes here.")], rotation=90), "r.pdf")
    els = store.load(doc_id)["pages"][0]["elements"]
    head = next(e for e in els if "Heading" in e["text"])
    m = evidence.locate(doc_id, 1, "Annual Report Heading")
    hx0, hy0, hx1, hy1 = head["bbox"]
    bx0, by0, bx1, by1 = m["boxes"][0]
    assert hx0 <= bx0 + 1 and hy0 <= by0 + 1 and hx1 >= bx1 - 1 and hy1 >= by1 - 1  # the paragraph box contains the word boxes


def test_cropped_pages_keep_boxes_inside_the_visible_area(client):
    doc_id = _upload(client, _pdf([(100, 120, "Seville permit delay costs 3.2 million"), (100, 150, "Interest rate exposure is hedged for 70% of debt.")], cropbox=(50, 50, 450, 400)), "crop.pdf")
    page = store.load(doc_id)["pages"][0]
    m = evidence.locate(doc_id, 1, "Seville permit delay costs 3.2 million")
    x0, y0, x1, y1 = m["boxes"][0]
    assert (page["width"], page["height"]) == (400, 350) and abs(x0 - 50) < 2 and 0 < y0 < page["height"]  # measured from the crop's corner


def test_scanned_pages_highlight_the_words_that_matched_not_the_whole_line(client):
    doc_id = _upload(client, (SAMPLES / "invoice_scan.png").read_bytes(), "scan2.png")
    line = evidence.locate(doc_id, 1, "Invoice No: INV-2041")
    word = evidence.locate(doc_id, 1, "INV-2041")
    assert word and line and word["boxes"][0][2] <= line["boxes"][0][2] + 1
    assert (word["boxes"][0][2] - word["boxes"][0][0]) < 0.8 * (line["boxes"][0][2] - line["boxes"][0][0])
    saved = json.loads((config.DATA_DIR / doc_id / "pages" / "1.ocr.json").read_text())
    assert saved["v"] == 2 and all(s.get("words") and len(s["cx"]) == len(s["text"]) for s in saved["lines"])


def test_a_number_decides_which_of_two_similar_passages_is_meant(client):
    doc_id = _upload(client, _pdf([(60, 100, "Net revenue was 100 million in 2023."), (60, 300, "Net revenue was 200 million in 2024.")]), "two.pdf")
    first, second = (evidence.locate(doc_id, 1, q)["boxes"][0] for q in ("Net revenue was 100 million", "Net revenue was 200 million"))
    assert first[1] < 150 < second[1]  # not the first "Net revenue" every time
    # an answer sentence that states a number the page prints elsewhere is not matched to the passage with a different number
    assert evidence.attribute("Net revenue was 200 million.", [(doc_id, 1)])[0]["boxes"][0][1] > 150


def test_only_the_words_that_matched_are_marked(client):
    doc_id = _upload(client, _pdf([(60, 100, "Alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron")]), "line.pdf")
    m = evidence.locate(doc_id, 1, "delta epsilon zeta eta")
    x0, _, x1, _ = m["boxes"][0]
    assert 60 < x0 and x1 < 400  # the sentence's other words are left alone


def test_a_retrieved_page_the_answer_did_not_use_is_not_a_citation(doc):
    hits = [{"doc_id": doc["id"], "doc_name": "report.pdf", "page": p, "kind": "text", "text": t, "relevance": 0.9, "score": 0.9, "bbox": None}
            for p, t in ((1, "Revenue was $120 million"), (2, "Invoice"), (3, "Contact"))]
    out = evidence.build_sources(hits, "x", [{"page": 1, "quote": "Revenue was $120 million in 2022"}])
    assert [s["page"] for s in out] == [1]
    out = evidence.build_sources(hits, "x", [], cited=[2])  # nothing located, but the model named page 2
    assert [s["page"] for s in out] == [2] and out[0]["boxes"] == []


def test_ocr_lines_saved_without_words_are_read_again_for_word_boxes(client):
    doc_id = _upload(client, (SAMPLES / "invoice_scan.png").read_bytes(), "old.png")
    f = config.DATA_DIR / doc_id / "pages" / "1.ocr.json"
    f.write_text(json.dumps([{"text": s["text"], "box": s["box"]} for s in json.loads(f.read_text())["lines"]]))  # the format before word boxes
    evidence._units_cache.clear()
    m = evidence.locate(doc_id, 1, "INV-2041")
    assert m and json.loads(f.read_text())["v"] == 2


def test_the_source_that_answers_the_opening_sentence_comes_first(doc):
    hits = [{"doc_id": doc["id"], "doc_name": "report.pdf", "page": p, "kind": "text", "text": t, "relevance": 0.9, "score": 0.9, "bbox": None}
            for p, t in ((1, "Revenue was $120 million"), (2, "Invoice No: INV-2041"))]
    quotes = [{"page": 1, "quote": "Revenue was $120 million in 2022"}, {"page": 2, "quote": "Invoice No: INV-2041"}]
    out = evidence.build_sources(hits, "The invoice number is INV-2041. Revenue was also reported.", quotes)
    assert [s["page"] for s in out] == [2, 1]


def _ocr(text: str, x0=50.0, w=7.0):
    """An OCR line as the recogniser reports it: words are only as separate as it kept them, every character has its own extent."""
    ext = [[x0 + i * w, x0 + (i + 1) * w] for i in range(len(text))]
    words, at = [], 0
    for part in text.split(" "):
        words.append({"t": part, "box": [x0 + at * w, 100.0, x0 + (at + len(part)) * w, 114.0]})
        at += len(part) + 1
    return {"text": text, "box": [x0, 100.0, x0 + len(text) * w, 114.0], "words": words, "cx": ext}


def test_words_the_recogniser_ran_together_are_cut_at_the_words_being_looked_for(doc, monkeypatch):
    seg = _ocr("andPortugal.Thechiefexecutiveofficer,MartaOliveira,joinedinApril2021afterleading thegrid")
    monkeypatch.setattr(evidence, "_ocr_segments", lambda *a: [seg])
    evidence._units_cache.clear()
    store_page = store.load(doc["id"])["pages"][0]
    monkeypatch.setitem(store_page, "method", "ocr")
    m = evidence.locate(doc["id"], 1, "The chief executive officer, Marta Oliveira, joined in April 2021")
    assert m and m["method"] == "ocr"
    x0, _, x1, _ = m["boxes"][0]
    text = seg["text"]
    start, end = text.index("chief"), text.index("2021") + 4  # a passage never starts on "The"
    pad = evidence.OCR_PAD * 14 + 0.5
    assert abs(x0 - (50 + start * 7)) < pad and abs(x1 - (50 + end * 7)) < pad  # exactly the characters of the quote, not the whole line
    assert evidence.locate(doc["id"], 1, "The chief executive officer, John Smith, joined in March 1999") is None
    evidence._units_cache.clear()


def test_a_one_character_misreading_in_a_long_word_still_finds_the_passage(doc, monkeypatch):
    monkeypatch.setattr(evidence, "_ocr_segments", lambda *a: [_ocr("Net revenue rose to EUR 48.6 milion in the Sevile region")])
    evidence._units_cache.clear()
    monkeypatch.setitem(store.load(doc["id"])["pages"][0], "method", "ocr")
    m = evidence.locate(doc["id"], 1, "Net revenue rose to EUR 48.6 million in the Seville region")
    assert m and m["recall"] == 1.0
    evidence._units_cache.clear()


def test_a_figure_that_is_the_whole_page_is_not_a_highlight(client):
    doc_id = _upload(client, (SAMPLES / "invoice_scan.png").read_bytes(), "whole.png")  # a scan is one page-sized image
    page = store.load(doc_id)["pages"][0]
    hit = {"doc_id": doc_id, "doc_name": "whole.png", "page": 1, "kind": "figure", "text": "scan", "relevance": 0.9, "score": 0.9, "bbox": [0, 0, page["width"], page["height"]]}
    assert evidence.build_sources([hit], "unrelated words here", [])[0]["boxes"] == []
    small = {**hit, "bbox": [50, 50, 200, 150]}
    assert evidence.build_sources([small], "unrelated words here", [])[0]["boxes"] == [[50, 50, 200, 150]]
