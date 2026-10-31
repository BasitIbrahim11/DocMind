"""Model-backed endpoints: Q&A, extraction, comparison, search, claim verification and timelines."""
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from . import auth, compare as cmp, evidence, extract as ext, prefs, qa, store, timeline as tl, verify as vf
from .auth_routes import current_user
from .deps import ai_user, heavy_user, history, own

router = APIRouter(prefix="/api")


class AskReq(BaseModel):
    question: str = Field(min_length=1, max_length=4000)
    doc_ids: list[str] = Field(max_length=50)
    top_k: int = Field(6, ge=1, le=20)
    history: list[dict] | None = None
    length: Literal["short", "balanced", "detailed"] | None = None  # default: the user's saved answer length


class CompareReq(BaseModel):
    a: str
    b: str


class CompareAskReq(CompareReq):
    question: str = Field(min_length=1, max_length=4000)
    history: list[dict] | None = None
    length: Literal["short", "balanced", "detailed"] | None = None


class ExtractReq(BaseModel):
    doc_id: str
    pages: list[int] | None = None
    schema_: dict[str, str] | None = None
    mode: str = "invoice"  # a template key (see /api/extract/templates) or "auto"


class SearchReq(BaseModel):
    query: str = Field(min_length=1, max_length=500)
    doc_ids: list[str] | None = Field(None, max_length=200)  # default: the whole library
    top_k: int = Field(12, ge=1, le=40)


@router.post("/ask")
def ask(req: AskReq, user: dict = Depends(ai_user)):
    if not req.doc_ids:
        raise HTTPException(400, "Select at least one document")
    for d in req.doc_ids:
        own(d, user)
    p = prefs.get(user["id"])
    res = qa.ask(req.question, req.doc_ids, req.top_k, history(req.history), req.length or p["answer_length"], followups=p["followups"])
    auth.log_event(user["id"], "ask", "Q&A session", f"“{req.question[:80]}”")
    return res


@router.get("/extract/templates")
def templates(_: dict = Depends(current_user)):
    return [{"key": k, "label": v[0], "fields": v[1]} for k, v in ext.TEMPLATES.items()]


@router.post("/extract")
def extract(req: ExtractReq, user: dict = Depends(heavy_user)):
    own(req.doc_id, user)
    try:
        res = ext.extract(req.doc_id, req.pages, req.schema_, req.mode)
    except KeyError:
        raise HTTPException(404, "Document not ready")
    auth.log_event(user["id"], "extract", "Data extracted", (store.get_meta(req.doc_id) or {}).get("name", ""))
    return res


@router.post("/compare")
def compare(req: CompareReq, user: dict = Depends(heavy_user)):
    own(req.a, user), own(req.b, user)
    try:
        res = cmp.compare(req.a, req.b)
    except KeyError:
        raise HTTPException(404, "Document not ready")
    auth.log_event(user["id"], "compare", "Documents compared", " vs ".join((store.get_meta(i) or {}).get("name", "") for i in (req.a, req.b)))
    return res


@router.post("/compare/ask")
def compare_ask(req: CompareAskReq, user: dict = Depends(ai_user)):
    own(req.a, user), own(req.b, user)
    try:
        return cmp.ask(req.a, req.b, req.question, history(req.history), req.length or prefs.get(user["id"])["answer_length"])
    except KeyError:
        raise HTTPException(404, "Document not ready")


@router.post("/search")
def search(req: SearchReq, user: dict = Depends(current_user)):
    """Hybrid (semantic + keyword) search across the caller's ready documents."""
    ready = {m["id"] for m in store.list_docs(user["id"]) if m.get("status") == "ready"}
    ids = [i for i in (req.doc_ids if req.doc_ids is not None else ready) if i in ready]
    return {"query": req.query, "results": qa.search(req.query, ids, req.top_k) if ids else [], "searched": len(ids)}


class VerifyReq(BaseModel):
    text: str = Field(min_length=3, max_length=4000)  # one claim per line, or a paragraph
    doc_ids: list[str] = Field(min_length=1, max_length=50)


class TimelineReq(BaseModel):
    doc_ids: list[str] = Field(min_length=1, max_length=50)
    refresh: bool = False


@router.post("/verify")
def verify(req: VerifyReq, user: dict = Depends(heavy_user)):
    """Checks each claim against the selected documents: supported / partially supported / contradicted / not found, with quotes."""
    for d in req.doc_ids:
        own(d, user)
    res = vf.verify(req.text, req.doc_ids)
    auth.log_event(user["id"], "verify", "Claims verified", f"{res['checked']} claim(s): {res['summary']['supported']} supported")
    return res


@router.post("/timeline")
def timeline(req: TimelineReq, user: dict = Depends(heavy_user)):
    """Dated events across the selected documents, oldest first."""
    for d in req.doc_ids:
        own(d, user)
        if not store.load(d):
            raise HTTPException(404, "Document not ready")
    if req.refresh:
        for d in req.doc_ids:
            tl.build(d)
    res = tl.merged(req.doc_ids)
    for e in res["events"]:  # where the event's sentence is printed (empty when it can't be pinned down: the page is still linked)
        e["boxes"] = evidence.locate_line(e["doc_id"], e["page"], e["detail"]) or evidence.locate_line(e["doc_id"], e["page"], e["title"])
    auth.log_event(user["id"], "timeline", "Timeline built", f"{len(res['events'])} event(s)")
    return res
