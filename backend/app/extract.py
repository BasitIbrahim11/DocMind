"""Structured extraction (invoices/forms) with validated JSON output."""
import re
from datetime import date, datetime

from pydantic import BaseModel, field_validator

from . import llm, store


class LineItem(BaseModel):
    description: str
    quantity: float | None = None
    unit_price: float | None = None
    amount: float | None = None


class Invoice(BaseModel):
    invoice_number: str | None = None
    vendor_name: str | None = None
    invoice_date: date | None = None
    due_date: date | None = None
    currency: str | None = None
    subtotal: float | None = None
    tax: float | None = None
    total_amount: float | None = None
    line_items: list[LineItem] = []

    @field_validator("invoice_date", "due_date", mode="before")
    @classmethod
    def _d(cls, v):
        return parse_date(v) if isinstance(v, str) else v

    @field_validator("subtotal", "tax", "total_amount", mode="before")
    @classmethod
    def _n(cls, v):
        if isinstance(v, str):
            v = re.sub(r"[^\d.\-]", "", v.replace(",", "")) or None
            return float(v) if v else None
        return v


FMTS = ["%Y-%m-%d", "%d/%m/%Y", "%m/%d/%Y", "%d-%m-%Y", "%B %d, %Y", "%b %d, %Y", "%d %B %Y", "%d %b %Y", "%m/%d/%y"]


def parse_date(s: str):
    s = s.strip().replace("Sept", "Sep")
    for f in FMTS:
        try:
            return datetime.strptime(s, f).date()
        except ValueError:
            pass
    return None


AMT = r"([$€£₹]?\s?\d[\d,]*\.?\d*)"
DATE = r"(\d{4}-\d{2}-\d{2}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|[A-Za-z]{3,9}\.? \d{1,2},? \d{4}|\d{1,2} [A-Za-z]{3,9}\.? \d{4})"


def _first(pats, text, flags=re.I):
    for p in pats:
        m = re.search(p, text, flags)
        if m:
            return m.group(1).strip()
    return None


def heuristic(text: str) -> dict:
    cur = _first([r"([$€£₹])\s?\d"], text)
    cur = {"$": "USD", "€": "EUR", "£": "GBP", "₹": "INR"}.get(cur or "", cur)
    vendor = _first([r"(?:vendor|supplier|from|seller|bill(?:ed)? from)\s*[:\-]\s*(.+)"], text)
    if not vendor:
        lines = [l.strip() for l in text.splitlines() if l.strip()]
        vendor = next((l for l in lines if not re.search(r"invoice|^\d|date|page", l, re.I) and len(l) < 60), None)
    totals = re.findall(r"(?:grand\s+total|total\s+due|amount\s+due|balance\s+due|total)\s*(?:amount)?\s*[:\-]?\s*" + AMT,
                        text, re.I)
    return {
        "invoice_number": _first([r"invoice\s*(?:no\.?|number|#|num)\s*[:#\-]?\s*([A-Z0-9][\w\-/]+)", r"inv[-\s#:]+([\w\-/]+)"], text),
        "vendor_name": vendor,
        "invoice_date": _first([r"(?:invoice\s*)?date(?:\s*of\s*issue)?\s*[:\-]?\s*" + DATE], text),
        "due_date": _first([r"(?:due|payment)\s*date\s*[:\-]?\s*" + DATE, r"due\s*(?:on|by)?\s*[:\-]?\s*" + DATE], text),
        "currency": cur,
        "subtotal": _first([r"sub\s*-?total\s*[:\-]?\s*" + AMT], text),
        "tax": _first([r"(?:tax|vat|gst)[^\d\n]{0,15}" + AMT], text),
        "total_amount": totals[-1] if totals else None,
    }


def extract(doc_id: str, pages: list[int] | None = None, schema: dict[str, str] | None = None,
            mode: str = "invoice") -> dict:
    """Reasoning-first extraction. mode: invoice | auto (model picks fields). Custom `schema` overrides both."""
    from . import insights
    data = store.load(doc_id)
    if not data:
        raise KeyError(doc_id)
    if not llm.available():
        res = _extract_basic(doc_id, pages, schema)
        res.setdefault("reasoning", [])
        res["notes"] = "Connect a model in Settings for reasoning-based extraction (document-type detection, conflict resolution, verification)."
        return res
    nums = pages or list(range(1, len(data["pages"]) + 1))
    text = "\n\n".join(f"--- page {n} ---\n{store.page_text(doc_id, n)}" for n in nums)[:40000]
    if schema:
        target = "Extract exactly these fields: " + ", ".join(f"{k} ({v})" for k, v in schema.items())
    elif mode == "auto":
        target = ("First decide what kind of document this is, then extract every field a business user would want "
                  "(identifiers, parties, dates, amounts, statuses, line items/tables). Choose sensible snake_case keys.")
    else:
        target = ("Extract invoice data with keys: invoice_number, vendor_name, invoice_date (YYYY-MM-DD), due_date (YYYY-MM-DD), "
                  "currency (ISO code), subtotal, tax, total_amount (numbers), line_items [{description, quantity, unit_price, amount}].")
    prompt = (f"Document overview:\n{insights.context_for(doc_id, 2500)}\n\nDocument text:\n{text}\n\n{target}\n"
              "Think like an auditor: locate each value, resolve conflicting candidates, normalise dates/numbers, and verify arithmetic "
              "(e.g. subtotal + tax = total). Use null when truly absent; never invent values.\n"
              'Reply as JSON: {"reasoning": [str], "document_type": str, "data": {...}, "field_confidence": {field: 0..1}, '
              '"field_pages": {field: int}, "issues": [str]}')
    imgs = [b for b in (store.page_image(doc_id, n) for n in nums[:2]) if b]
    res = llm.parse_json(llm.chat(prompt, "You are a meticulous document-extraction analyst. Return only JSON.",
                                  images=imgs, json_mode=True, max_tokens=3000))
    if not res or not isinstance(res.get("data"), dict):
        out = _extract_basic(doc_id, pages, schema)
        out["reasoning"] = []
        return out
    raw, errors = res["data"], llm.as_list(res.get("issues"))
    if not schema and mode == "invoice":
        for k, v in heuristic(text).items():
            if raw.get(k) in (None, "", []):
                raw[k] = v
        try:
            inv = Invoice.model_validate(raw)
            raw = inv.model_dump(mode="json")
            if inv.subtotal is not None and inv.tax is not None and inv.total_amount is not None \
                    and abs(inv.subtotal + inv.tax - inv.total_amount) > 0.02:
                errors.append("subtotal + tax does not equal total_amount")
        except Exception as e:
            errors.append(str(e)[:200])
    return {"data": raw, "valid": not errors, "errors": errors, "method": "llm", "reasoning": llm.as_list(res.get("reasoning")),
            "document_type": res.get("document_type"), "field_confidence": res.get("field_confidence") if isinstance(res.get("field_confidence"), dict) else {},
            "field_pages": res.get("field_pages") if isinstance(res.get("field_pages"), dict) else {}}


def _extract_basic(doc_id: str, pages: list[int] | None = None, schema: dict[str, str] | None = None) -> dict:
    data = store.load(doc_id)
    if not data:
        raise KeyError(doc_id)
    nums = pages or list(range(1, len(data["pages"]) + 1))
    text = "\n\n".join(f"--- page {n} ---\n{store.page_text(doc_id, n)}" for n in nums)[:24000]
    method = "heuristic"
    raw: dict = {}

    if schema:  # custom field extraction (LLM required; heuristic fallback = label regex)
        fields = ", ".join(f'"{k}": {v}' for k, v in schema.items())
        res = llm.parse_json(llm.chat(f"Extract these fields from the document as JSON (null if absent): {{{fields}}}\n\n{text}",
                                      "Return only JSON.", json_mode=True))
        if res:
            return {"data": res, "valid": True, "errors": [], "method": "llm"}
        out = {k: _first([rf"{re.escape(k.replace('_', ' '))}\s*[:\-]\s*(.+)"], text) for k in schema}
        return {"data": out, "valid": True, "errors": [], "method": "heuristic"}

    imgs = [b for b in (store.page_image(doc_id, n) for n in nums[:2]) if b]
    prompt = ("Extract invoice data as JSON with keys: invoice_number, vendor_name, invoice_date (YYYY-MM-DD), due_date (YYYY-MM-DD), "
              "currency (ISO code), subtotal, tax, total_amount (numbers), line_items [{description, quantity, unit_price, amount}]. "
              "Use null when absent. Do not invent values.\n\n" + text)
    res = llm.parse_json(llm.chat(prompt, "Return only JSON.", images=imgs, json_mode=True, max_tokens=2000))
    if res:
        raw, method = res, "llm"
    heur = heuristic(text)
    for k, v in heur.items():  # fill gaps the LLM left empty
        if raw.get(k) in (None, "", []):
            raw[k] = v
    errors = []
    try:
        inv = Invoice.model_validate(raw)
    except Exception as e:
        inv = Invoice()
        errors.append(str(e))
    if inv.subtotal is not None and inv.tax is not None and inv.total_amount is not None:
        if abs(inv.subtotal + inv.tax - inv.total_amount) > 0.02:
            errors.append("subtotal + tax does not equal total_amount")
    missing = [k for k in ("invoice_number", "vendor_name", "invoice_date", "total_amount") if getattr(inv, k) is None]
    errors += [f"missing field: {k}" for k in missing]
    return {"data": inv.model_dump(mode="json"), "valid": not errors, "errors": errors, "method": method}
