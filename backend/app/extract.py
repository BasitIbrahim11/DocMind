"""Structured extraction with templates, validation and arithmetic checks. Model-first, regex fallback."""
import re
from datetime import date, datetime

from pydantic import BaseModel, field_validator

from . import evidence, llm, store

# template -> (label, instruction naming the keys to extract)
TEMPLATES: dict[str, tuple[str, str]] = {
    "invoice": ("Invoice", "invoice_number, vendor_name, invoice_date (YYYY-MM-DD), due_date (YYYY-MM-DD), currency (ISO code), "
                           "subtotal, tax, total_amount (numbers), line_items [{description, quantity, unit_price, amount}]"),
    "receipt": ("Receipt", "merchant_name, merchant_address, date (YYYY-MM-DD), time, currency (ISO code), subtotal, tax, tip, "
                           "total_amount (numbers), payment_method, line_items [{description, quantity, unit_price, amount}]"),
    "resume": ("Resume / CV", "full_name, email, phone, location, headline, skills [str], languages [str], "
                              "experience [{company, title, start, end, summary}], education [{institution, degree, year}]"),
    "contract": ("Contract", "title, parties [str], effective_date (YYYY-MM-DD), end_date (YYYY-MM-DD), term, governing_law, "
                             "payment_terms, termination_clause, liability_cap, renewal_terms, signatories [str]"),
    "id_document": ("ID document", "document_type, full_name, document_number, date_of_birth (YYYY-MM-DD), nationality, "
                                   "issue_date (YYYY-MM-DD), expiry_date (YYYY-MM-DD), issuing_authority, address"),
    "bank_statement": ("Bank statement", "account_holder, bank_name, account_number (masked), statement_period, currency, "
                                         "opening_balance, closing_balance (numbers), transactions [{date, description, amount, balance}]"),
}
MONEY_KEYS = {"subtotal", "tax", "tip", "total_amount", "opening_balance", "closing_balance", "amount", "unit_price"}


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
        return to_number(v) if isinstance(v, str) else v


FMTS = ["%Y-%m-%d", "%d/%m/%Y", "%m/%d/%Y", "%d-%m-%Y", "%B %d, %Y", "%b %d, %Y", "%d %B %Y", "%d %b %Y", "%m/%d/%y"]


def parse_date(s: str):
    s = re.sub(r"\bSept\b", "Sep", s.strip())  # "Sept 5" → "Sep 5" without breaking "September"
    for f in FMTS:
        try:
            return datetime.strptime(s, f).date()
        except ValueError:
            pass
    return None


def to_number(v):
    if isinstance(v, str):
        v = re.sub(r"[^\d.\-]", "", v.replace(",", "")) or None
        return float(v) if v else None
    return v


AMT = r"([$€£₹]?\s?\d[\d,]*\.?\d*)"
DATE = r"(\d{4}-\d{2}-\d{2}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|[A-Za-z]{3,9}\.? \d{1,2},? \d{4}|\d{1,2} [A-Za-z]{3,9}\.? \d{4})"


def _first(pats, text, flags=re.I):
    for p in pats:
        m = re.search(p, text, flags)
        if m:
            return m.group(1).strip()
    return None


def heuristic(text: str) -> dict:
    """Regex-only invoice extraction: fills gaps the model left and powers extractive mode."""
    cur = _first([r"([$€£₹])\s?\d"], text)
    cur = {"$": "USD", "€": "EUR", "£": "GBP", "₹": "INR"}.get(cur or "", cur)
    vendor = _first([r"(?:vendor|supplier|from|seller|bill(?:ed)? from)\s*[:\-]\s*(.+)"], text)
    if not vendor:
        lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
        vendor = next((ln for ln in lines if not re.search(r"invoice|^\d|date|page", ln, re.I) and len(ln) < 60), None)
    totals = re.findall(r"(?:grand\s+total|total\s+due|amount\s+due|balance\s+due|total)\s*(?:amount)?\s*[:\-]?\s*" + AMT, text, re.I)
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


def _label_scan(keys, text: str) -> dict:
    """Last-resort extraction: 'Field name: value' lines."""
    return {k: _first([rf"{re.escape(k.replace('_', ' '))}\s*[:\-]\s*(.+)"], text) for k in keys}


def _clean(raw: dict) -> dict:
    """Normalises numbers the model returned as strings (recursively)."""
    def fix(k, v):
        if isinstance(v, dict):
            return {a: fix(a, b) for a, b in v.items()}
        if isinstance(v, list):
            return [fix(k, x) for x in v]
        return to_number(v) if k in MONEY_KEYS and isinstance(v, str) else v
    return {k: fix(k, v) for k, v in raw.items()}


def _arithmetic(data: dict) -> list[str]:
    issues = []
    s, t, tot = (data.get(k) for k in ("subtotal", "tax", "total_amount"))
    if all(isinstance(x, (int, float)) for x in (s, t, tot)) and abs(s + t + (data.get("tip") or 0) - tot) > 0.02:
        issues.append("subtotal + tax does not equal total_amount")
    items = data.get("line_items")
    if isinstance(items, list) and items and isinstance(s, (int, float)):
        amounts = [i.get("amount") for i in items if isinstance(i, dict) and isinstance(i.get("amount"), (int, float))]
        if amounts and len(amounts) == len(items) and abs(sum(amounts) - s) > 0.02 * len(amounts):
            issues.append(f"line items add up to {round(sum(amounts), 2)}, but the subtotal is {s}")
    return issues


def _pages_text(doc_id: str, nums: list[int], limit: int) -> str:
    return "\n\n".join(f"--- page {n} ---\n{store.page_text(doc_id, n)}" for n in nums)[:limit]


def extract(doc_id: str, pages: list[int] | None = None, schema: dict[str, str] | None = None, mode: str = "invoice") -> dict:
    """mode: a template key | "auto" (the model decides the fields). A custom `schema` {field: description} overrides both."""
    from . import insights
    data = store.load(doc_id)
    if not data:
        raise KeyError(doc_id)
    nums = pages or list(range(1, len(data["pages"]) + 1))
    text = _pages_text(doc_id, nums, 36000)
    template = mode if mode in TEMPLATES and not schema else None

    if schema:
        target = "Extract exactly these fields: " + ", ".join(f"{k} ({v})" for k, v in schema.items())
    elif template:
        target = f"Extract {TEMPLATES[template][0].lower()} data with keys: {TEMPLATES[template][1]}."
    else:
        target = ("First decide what kind of document this is, then extract every field a business user would want "
                  "(identifiers, parties, dates, amounts, statuses, line items/tables). Choose sensible snake_case keys.")
    res = None
    if llm.available():
        prompt = (f"Document overview:\n{insights.context_for(doc_id, 2000)}\n\nDocument text:\n{text}\n\n{target}\n"
                  "Think like an auditor: locate each value, resolve conflicting candidates, normalise dates and numbers, and verify "
                  "arithmetic (e.g. subtotal + tax = total). Use null when truly absent; never invent values.\n"
                  'Reply as JSON: {"reasoning": [str], "document_type": str, "data": {...}, "field_confidence": {field: 0..1}, '
                  '"field_pages": {field: int}, "issues": [str]}')
        imgs = [b for b in (store.page_image(doc_id, n) for n in nums[:2]) if b]
        res = llm.chat_json(prompt, "You are a meticulous document-extraction analyst. Return only JSON.", imgs, max_tokens=2500)
        if res and not isinstance(res.get("data"), dict):
            res = None

    if res:
        raw, errors, method = res["data"], [], "llm"
    else:
        raw, errors, method = {}, [], "heuristic"
        if schema:
            raw = _label_scan(schema, text)
        elif template == "invoice":
            raw = heuristic(text)
    if template == "invoice":
        for k, v in heuristic(text).items():
            if raw.get(k) in (None, "", []):
                raw[k] = v
        try:
            raw = Invoice.model_validate(raw).model_dump(mode="json")
        except Exception as e:
            errors.append(str(e)[:200])
        if method == "heuristic":
            errors += [f"missing field: {k}" for k in ("invoice_number", "vendor_name", "invoice_date", "total_amount") if raw.get(k) is None]
    else:
        raw = _clean(raw)
    errors += [e for e in _arithmetic(raw) if e not in errors]

    res = res or {}
    # `errors` are deterministic checks only (arithmetic, required fields, types), so `valid` means something. What the model
    # remarks about the document ("marked as a sample", "no contact details") is advisory and kept apart as `warnings`.
    out = {"data": raw, "valid": not errors, "errors": errors, "warnings": llm.as_list(res.get("issues"), 6), "method": method, "template": template or ("custom" if schema else "auto"),
           "reasoning": llm.as_list(res.get("reasoning")), "document_type": res.get("document_type"),
           "field_confidence": res.get("field_confidence") if isinstance(res.get("field_confidence"), dict) else {},
           "field_pages": res.get("field_pages") if isinstance(res.get("field_pages"), dict) else {}}
    out["evidence"] = evidence.for_fields(doc_id, raw, out["field_pages"], nums)
    if method == "heuristic":
        out["notes"] = ("The AI model is unavailable, so fields were found by pattern matching only."
                        if template in (None, "invoice") or schema else "This template needs the AI model; pattern matching only handles invoices.")
    return out
