"""Document library: upload, listing, page images, figures, overview, report and privacy endpoints."""
import re
import uuid
from typing import Literal
from pathlib import Path
from urllib.parse import unquote

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import Response
from starlette.concurrency import run_in_threadpool
from pydantic import BaseModel, Field

from . import auth, config, insights, llm, prefs, privacy, report, store, visual
from .auth_routes import current_user
from .deps import ALLOWED, heavy_user, own, public, valid_upload, ai_user

router = APIRouter(prefix="/api/documents")


class VisualAskReq(BaseModel):
    question: str = Field(min_length=1, max_length=4000)


class AnalyzeReq(BaseModel):
    depth: Literal["short", "balanced", "detailed"] = "balanced"


class RedactReq(BaseModel):
    kinds: list[str] | None = None


def _ready(doc_id: str) -> dict:
    d = store.load(doc_id)
    if not d:
        raise HTTPException(404, "Document not ready")
    return d


def _attachment(name: str, ext: str, suffix: str) -> dict:
    stem = re.sub(r"[^\w.\- ]", "_", name.rsplit(".", 1)[0])[:80] or "document"
    return {"Content-Disposition": f'attachment; filename="{stem}{suffix}.{ext}"'}


@router.get("")
def documents(user: dict = Depends(current_user)):
    prefs.purge_expired(user["id"])  # honours the user's "auto-delete files after" setting
    return [public(store.backfill(m)) for m in store.list_docs(user["id"])]


@router.post("")
async def upload(request: Request, user: dict = Depends(current_user)):
    """The file is the raw request body (filename in `X-File-Name`, URL-encoded). It is streamed to disk in 1 MB writes, never
    held in memory, and an oversized or over-quota upload is refused from Content-Length before a single byte is read."""
    name = Path(unquote(request.headers.get("x-file-name", "")).strip()).name[:255]
    ext = name.rsplit(".", 1)[-1].lower() if "." in name else ""
    if ext not in ALLOWED:
        raise HTTPException(400, f"Unsupported file type .{ext}" if ext else "Missing file name (X-File-Name header)")
    limit = config.MAX_UPLOAD_MB * 1024 * 1024
    quota = config.STORAGE_QUOTA_MB * 1048576
    used = store.used_bytes(user["id"])
    declared = int(request.headers.get("content-length") or 0)
    if declared > limit:
        raise HTTPException(413, f"File too large (limit {config.MAX_UPLOAD_MB} MB)")
    if quota and used + declared > quota:
        raise HTTPException(413, "Storage is full. Delete some documents to free up space.")
    tmp = config.DATA_DIR / f".upload-{uuid.uuid4().hex}"
    size, head, buf = 0, b"", bytearray()
    try:
        with open(tmp, "wb") as out:
            async for chunk in request.stream():
                if len(head) < 8:
                    head += chunk[:8 - len(head)]
                    if len(head) >= 8 and not valid_upload(ext, head):
                        raise HTTPException(400, f"This file is not a valid .{ext}")
                size += len(chunk)
                if size > limit:
                    raise HTTPException(413, f"File too large (limit {config.MAX_UPLOAD_MB} MB)")
                buf += chunk
                if len(buf) >= 1048576:
                    await run_in_threadpool(out.write, bytes(buf))
                    buf.clear()
            if buf:
                await run_in_threadpool(out.write, bytes(buf))
        if size == 0:
            raise HTTPException(400, "Empty file")
        if len(head) < 8 or not valid_upload(ext, head):
            raise HTTPException(400, f"This file is not a valid .{ext}")
        if quota and used + size > quota:
            raise HTTPException(413, "Storage is full. Delete some documents to free up space.")
        meta = store.create_from_file(name, tmp, size, user["id"])
    except BaseException:
        tmp.unlink(missing_ok=True)
        raise
    store.enqueue(meta["id"])
    return public(meta)


@router.get("/{doc_id}")
def document(doc_id: str, user: dict = Depends(current_user)):
    return public(own(doc_id, user))


@router.delete("/{doc_id}")
def remove(doc_id: str, user: dict = Depends(current_user)):
    own(doc_id, user)
    store.delete(doc_id)
    return {"ok": True}


@router.get("/{doc_id}/pages/{page}/image")
def page_image(doc_id: str, page: int, user: dict = Depends(current_user)):
    own(doc_id, user)
    img = store.page_image(doc_id, page)
    if not img:
        raise HTTPException(404)
    return Response(img, media_type="image/png", headers={"Cache-Control": "private, max-age=3600"})


@router.get("/{doc_id}/pages/{page}")
def page_info(doc_id: str, page: int, user: dict = Depends(current_user)):
    own(doc_id, user)
    d = store.load(doc_id)
    if not d or not 1 <= page <= len(d["pages"]):
        raise HTTPException(404)
    return d["pages"][page - 1]


@router.get("/{doc_id}/overview")
def overview(doc_id: str, refresh: bool = False, user: dict = Depends(current_user)):
    own(doc_id, user)
    _ready(doc_id)
    if not prefs.get(user["id"])["ai_summaries"]:  # AI summaries turned off in Settings
        return insights.with_evidence(doc_id, insights.basic(doc_id, refresh))
    return insights.with_evidence(doc_id, insights.get(doc_id, refresh))


@router.get("/{doc_id}/summary")
def summary(doc_id: str, length: Literal["short", "balanced", "detailed"] = "balanced", refresh: bool = False, user: dict = Depends(ai_user)):
    """The executive summary at the chosen length, each sentence linked to the passage it was written from."""
    own(doc_id, user)
    _ready(doc_id)
    return insights.summary(doc_id, length, prefs.get(user["id"])["ai_summaries"], refresh)


@router.get("/{doc_id}/report")
def export_report(doc_id: str, user: dict = Depends(current_user)):
    """The overview as a downloadable Markdown report (includes the privacy scan when one exists)."""
    m = own(doc_id, user)
    _ready(doc_id)
    ov = insights.basic(doc_id) if not prefs.get(user["id"])["ai_summaries"] else insights.get(doc_id)
    return Response(report.markdown(m["name"], ov, privacy.public(privacy.cached(doc_id))), media_type="text/markdown",
                    headers=_attachment(m["name"], "md", "-report"))


# ------------------------------------------------------------------ figures

def _fig(doc_id: str, page: int, idx: int, user: dict):
    own(doc_id, user)
    d = _ready(doc_id)
    for f in visual.list_figures(d["pages"]):
        if f["page"] == page and f["index"] == idx:
            return d["meta"]["source"], f
    raise HTTPException(404, "Figure not found")


@router.get("/{doc_id}/visuals")
def visuals(doc_id: str, user: dict = Depends(current_user)):
    own(doc_id, user)
    d = _ready(doc_id)
    return [{**f, "analysis": visual.cached(doc_id, f["page"], f["index"])} for f in visual.list_figures(d["pages"])]


@router.get("/{doc_id}/visuals/{page}/{idx}/image")
def visual_image(doc_id: str, page: int, idx: int, user: dict = Depends(current_user)):
    src, f = _fig(doc_id, page, idx, user)
    return Response(visual.crop_png(doc_id, src, page, f["bbox"]), media_type="image/png",
                    headers={"Cache-Control": "private, max-age=3600"})


@router.post("/{doc_id}/visuals/{page}/{idx}/analyze")
def visual_analyze(doc_id: str, page: int, idx: int, req: AnalyzeReq | None = None, user: dict = Depends(heavy_user)):
    """Analyses the figure at the requested depth (short · balanced · detailed)."""
    src, f = _fig(doc_id, page, idx, user)
    res = visual.analyze(doc_id, src, f, force=True, depth=(req or AnalyzeReq()).depth)
    auth.log_event(user["id"], "figures", "Figure analysed", f"Page {page}")
    return res


@router.post("/{doc_id}/visuals/{page}/{idx}/ask")
def visual_ask(doc_id: str, page: int, idx: int, req: VisualAskReq, user: dict = Depends(ai_user)):
    src, f = _fig(doc_id, page, idx, user)
    res = visual.analyze(doc_id, src, f)
    ctx = insights.context_for(doc_id, 2500)
    data = llm.chat_json(
        f"Document context:\n{ctx}\n\nPage text:\n{store.page_text(doc_id, page)[:2000]}\n\n"
        f"Figure analysis so far:\n{res.get('summary', '')}\n\nQuestion about this figure: {req.question}\n"
        'Look at the image and reason step by step (read values, relate them to the document, compute if needed). '
        'Reply as JSON: {"reasoning": [str], "answer": str}',
        images=[visual.crop_png(doc_id, src, page, f["bbox"])], max_tokens=1200)
    if data and data.get("answer"):
        return {"answer": str(data["answer"]), "reasoning": llm.as_list(data.get("reasoning")), "mode": "vlm"}
    return {"answer": "The vision model is not available, so this figure can't be queried.\n\n" + res.get("summary", ""),
            "reasoning": [], "mode": "basic"}


# ------------------------------------------------------------------ privacy

@router.get("/{doc_id}/privacy")
def privacy_result(doc_id: str, user: dict = Depends(current_user)):
    own(doc_id, user)
    return privacy.public(privacy.cached(doc_id))


@router.post("/{doc_id}/privacy/scan")
def privacy_scan(doc_id: str, user: dict = Depends(heavy_user)):
    own(doc_id, user)
    _ready(doc_id)
    res = privacy.public(privacy.scan(doc_id))
    auth.log_event(user["id"], "privacy", "Privacy scan finished", f"{res['total']} sensitive value(s) in {store.get_meta(doc_id)['name']}")
    return res


@router.post("/{doc_id}/privacy/redact")
def privacy_redact(doc_id: str, req: RedactReq, user: dict = Depends(heavy_user)):
    """A copy of the document with every detected value blacked out (text-layer PDFs; images are converted to PDF)."""
    m = own(doc_id, user)
    _ready(doc_id)
    data, hits = privacy.redact(doc_id, set(req.kinds) if req.kinds else None)
    if not hits:
        raise HTTPException(422, "Nothing could be redacted. Scanned pages have no text layer to black out.")
    auth.log_event(user["id"], "privacy", "Redacted copy created", f"{hits} region(s) in {m['name']}")
    return Response(data, media_type="application/pdf", headers={**_attachment(m["name"], "pdf", "-redacted"), "X-Redactions": str(hits)})
