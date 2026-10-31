"""Privacy scan + redaction and structured extraction (no model required)."""
import pymupdf

from app import config, extract, privacy, store
from conftest import make_pdf


def test_card_numbers_are_validated_with_luhn():
    found = privacy._regex_scan("Valid 4111 1111 1111 1111 and invalid 4111 1111 1111 1112", 1)
    cards = [f for f in found if f["kind"] == "credit_card"]
    assert [c["value"] for c in cards] == ["4111 1111 1111 1111"]


def test_detectors_cover_common_identifiers():
    text = "Mail jane@example.com, SSN 123-45-6789, IBAN GB82 WEST 1234 5698 7654 32, host 192.168.1.10, DOB: 04/05/1990"
    kinds = {f["kind"] for f in privacy._regex_scan(text, 1)}
    assert {"email", "ssn", "iban", "ip_address", "date_of_birth"} <= kinds
    assert privacy._mask("123-45-6789") == "12•••••••89"


def test_scan_reports_risk_and_hides_nothing_on_disk_but_masks_publicly(client, doc):
    r = client.post(f"/api/documents/{doc['id']}/privacy/scan")
    assert r.status_code == 200, r.text
    res = r.json()
    assert res["risk"] in ("medium", "high") and res["total"] >= 4 and res["pages"] == 3
    assert {"email", "ssn", "credit_card"} <= {i["kind"] for i in res["items"]}
    assert all("value" not in i for i in res["items"])  # raw values never leave the server
    assert "123-45-6789" not in r.text and "jane.doe@example.com" not in r.text
    assert client.get(f"/api/documents/{doc['id']}/privacy").json()["total"] == res["total"]
    email = next(i for i in res["items"] if i["kind"] == "email")  # each value is located on the page where it is printed
    page = str(email["pages"][0])
    d = pymupdf.open(config.DATA_DIR / doc["id"] / store.get_meta(doc["id"])["source"])
    assert "jane.doe@example.com" in d[int(page) - 1].get_text("text", clip=pymupdf.Rect(email["boxes"][page][0])).strip()


def test_redacted_pdf_no_longer_contains_the_sensitive_text(client, doc):
    client.post(f"/api/documents/{doc['id']}/privacy/scan")
    r = client.post(f"/api/documents/{doc['id']}/privacy/redact", json={})
    assert r.status_code == 200 and r.headers["content-type"] == "application/pdf" and int(r.headers["x-redactions"]) >= 3
    out = pymupdf.open("pdf", r.content)
    text = "".join(p.get_text() for p in out)
    assert "123-45-6789" not in text and "jane.doe@example.com" not in text and "4111 1111 1111 1111" not in text
    assert "Revenue" in text  # everything else is untouched
    only = client.post(f"/api/documents/{doc['id']}/privacy/redact", json={"kinds": ["ssn"]})
    assert "123-45-6789" not in "".join(p.get_text() for p in pymupdf.open("pdf", only.content))
    assert "jane.doe@example.com" in "".join(p.get_text() for p in pymupdf.open("pdf", only.content))


def test_privacy_endpoints_are_owner_only(client, doc, other_client):
    assert other_client.post(f"/api/documents/{doc['id']}/privacy/scan").status_code == 404
    assert other_client.get(f"/api/documents/{doc['id']}/report").status_code == 404


def test_invoice_heuristics_and_arithmetic_validation(client, doc):
    res = extract.extract(doc["id"], pages=[2], mode="invoice")
    d = res["data"]
    assert res["method"] == "heuristic" and d["invoice_number"] == "INV-2041" and d["total_amount"] == 110.0 and d["subtotal"] == 100.0
    assert d["vendor_name"] == "Globex Ltd" and d["invoice_date"] == "2024-03-05" and res["valid"] is True
    bad = extract._arithmetic({"subtotal": 100, "tax": 10, "total_amount": 150})
    assert bad == ["subtotal + tax does not equal total_amount"]
    assert extract._arithmetic({"subtotal": 30, "line_items": [{"amount": 10}, {"amount": 10}]})


def test_number_and_date_normalisation():
    assert extract.to_number("$1,299.50") == 1299.5 and extract.to_number("n/a") is None
    assert str(extract.parse_date("March 5, 2024")) == "2024-03-05" and extract.parse_date("garbage") is None
    assert str(extract.parse_date("September 5, 2024")) == "2024-09-05" and str(extract.parse_date("Sept 5, 2024")) == "2024-09-05"  # regression: "September" was mangled
    assert extract._clean({"total_amount": "€ 1,000", "line_items": [{"amount": "2.5"}]}) == {"total_amount": 1000.0, "line_items": [{"amount": 2.5}]}


def test_templates_endpoint_and_template_without_model(client, doc):
    keys = {t["key"] for t in client.get("/api/extract/templates").json()}
    assert {"invoice", "receipt", "resume", "contract", "id_document", "bank_statement"} <= keys
    r = client.post("/api/extract", json={"doc_id": doc["id"], "mode": "resume"}).json()
    assert r["method"] == "heuristic" and "needs the AI model" in r["notes"]
    custom = client.post("/api/extract", json={"doc_id": doc["id"], "schema_": {"vendor": "name"}}).json()
    assert custom["template"] == "custom" and custom["data"]["vendor"] == "Globex Ltd"


def test_store_page_text_roundtrip(doc):
    assert "Revenue was $120 million" in store.page_text(doc["id"], 1)
    assert make_pdf([["x"]]).startswith(b"%PDF")
