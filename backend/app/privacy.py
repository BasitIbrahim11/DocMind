"""Privacy scan: finds personal and sensitive data in a document and can produce a redacted PDF.
Deterministic detectors (regex + checksums) always run; the vision-language model adds names and postal addresses."""
import json
import re

import pymupdf as fitz

from . import config, evidence, llm, store

# kind -> (label, severity, pattern)
DETECTORS = {
    "email": ("Email address", "medium", re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")),
    "phone": ("Phone number", "medium", re.compile(r"(?<![\w.])(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)|\d{2,4})[\s.-]?\d{3,4}[\s.-]?\d{3,4}(?![\w.])")),
    "ssn": ("US Social Security number", "high", re.compile(r"\b\d{3}-\d{2}-\d{4}\b")),
    "credit_card": ("Payment card number", "high", re.compile(r"\b(?:\d[ -]?){13,19}\b")),
    "iban": ("IBAN", "high", re.compile(r"\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,4})?\b")),
    "ip_address": ("IP address", "low", re.compile(r"\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b")),
    "date_of_birth": ("Date of birth", "high", re.compile(r"(?:date of birth|dob|born)\s*[:\-]?\s*(\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{4}-\d{2}-\d{2}|[A-Za-z]{3,9}\.? \d{1,2},? \d{4})", re.I)),
    "passport": ("Passport / ID number", "high", re.compile(r"(?:passport|id|licen[sc]e)\s*(?:no\.?|number|#)?\s*[:\-]?\s*([A-Z0-9]{6,12})\b", re.I)),
}
SEVERITY = {"high": 3, "medium": 2, "low": 1}
_FILE = "privacy.json"


def _luhn(digits: str) -> bool:
    nums = [int(c) for c in digits[::-1]]
    return sum(n if i % 2 == 0 else (n * 2 - 9 if n * 2 > 9 else n * 2) for i, n in enumerate(nums)) % 10 == 0


def _valid(kind: str, value: str) -> bool:
    digits = re.sub(r"\D", "", value)
    if kind == "credit_card":
        return 13 <= len(digits) <= 19 and _luhn(digits)
    if kind == "phone":
        return 9 <= len(digits) <= 15 and len(set(digits)) > 2
    if kind == "passport":
        return any(c.isdigit() for c in value) and any(c.isalpha() or c.isdigit() for c in value) and not value.isalpha()
    return True


def _mask(value: str) -> str:
    v = value.strip()
    return v if len(v) <= 4 else v[:2] + "•" * (len(v) - 4) + v[-2:]


def _regex_scan(text: str, page: int) -> list[dict]:
    out = []
    for kind, (label, sev, pat) in DETECTORS.items():
        for m in pat.finditer(text):
            val = (m.group(1) if m.groups() else m.group(0)).strip()
            if _valid(kind, val):
                out.append({"kind": kind, "label": label, "severity": sev, "value": val, "page": page})
    return out


def _model_scan(doc_id: str, pages: list[int]) -> list[dict]:
    """Names and postal addresses are context-dependent, so the model finds them."""
    out = []
    for p in pages[:12]:
        text = store.page_text(doc_id, p)[:5000]
        if len(text.strip()) < 30:
            continue
        data = llm.chat_json(
            "List the personal data in this page that regex cannot find. Reply as JSON: "
            '{"names": [full names of private individuals], "addresses": [postal addresses]}. Copy each value exactly as written. '
            "Do not include company names, public figures quoted in text, or placeholders.\n\n" + text, max_tokens=600)
        for kind, label, key in (("person_name", "Person name", "names"), ("address", "Postal address", "addresses")):
            for v in llm.as_list((data or {}).get(key), 20):
                if v.strip() and v.strip() in text:  # only values really on the page; the model must not invent
                    out.append({"kind": kind, "label": label, "severity": "medium", "value": v.strip(), "page": p})
    return out


def scan(doc_id: str, use_model: bool = True) -> dict:
    """Runs every detector. The returned dict holds raw values: send it through public() before it leaves the server."""
    data = store.load(doc_id)
    if not data:
        raise KeyError(doc_id)
    pages = list(range(1, len(data["pages"]) + 1))
    found = [f for p in pages for f in _regex_scan(store.page_text(doc_id, p), p)]
    if use_model and llm.available():
        found += _model_scan(doc_id, pages)
    groups: dict[tuple, dict] = {}
    for f in found:
        g = groups.setdefault((f["kind"], f["value"].lower()), {**f, "pages": [], "count": 0})
        g["count"] += 1
        if f["page"] not in g["pages"]:
            g["pages"].append(f["page"])
    items = sorted(({**g, "preview": _mask(g["value"])} for g in groups.values()), key=lambda g: (-SEVERITY[g["severity"]], g["kind"]))
    for g in items:
        g.pop("page", None)
        # where the value is printed on each page it was found on (a page where it can't be pinned down simply has no entry)
        g["boxes"] = {str(pg): m["boxes"] for pg in g["pages"][:12] if (m := evidence.locate(doc_id, pg, g["value"]))}
    score = min(100, sum(SEVERITY[g["severity"]] * 8 for g in items))
    res = {"items": items, "total": sum(g["count"] for g in items),
           "by_kind": {k: sum(1 for g in items if g["kind"] == k) for k in sorted({g["kind"] for g in items})},
           "risk_score": score, "risk": "high" if score >= 60 else "medium" if score >= 25 else "low" if items else "none",
           "model_assisted": bool(use_model and llm.available()), "pages": len(pages)}
    (config.DATA_DIR / doc_id / _FILE).write_text(json.dumps(res))  # raw values stay on the server; see public()
    return res


def cached(doc_id: str) -> dict | None:
    try:
        return json.loads((config.DATA_DIR / doc_id / _FILE).read_text())
    except (FileNotFoundError, ValueError):
        return None


def public(res: dict | None) -> dict | None:
    """The scan result without raw values: the UI shows masked previews only."""
    if not res:
        return None
    return {**res, "items": [{k: v for k, v in g.items() if k != "value"} for g in res["items"]]}


def redact(doc_id: str, kinds: set[str] | None = None) -> tuple[bytes, int]:
    """Returns (redacted PDF bytes, number of regions blacked out). Needs a scan; works on pages that have a text layer."""
    res = cached(doc_id) or scan(doc_id)
    values = [g["value"] for g in res["items"] if not kinds or g["kind"] in kinds]
    meta = store.get_meta(doc_id)
    src = fitz.open(config.DATA_DIR / doc_id / meta["source"])
    doc = src if src.is_pdf else fitz.open("pdf", src.convert_to_pdf())
    hits = 0
    for page in doc:
        for v in values:
            for r in page.search_for(v):
                page.add_redact_annot(r, fill=(0, 0, 0))
                hits += 1
        page.apply_redactions(images=fitz.PDF_REDACT_IMAGE_NONE)
    doc.set_metadata({})
    out = doc.tobytes(garbage=3, deflate=True)
    doc.close()
    return out, hits
