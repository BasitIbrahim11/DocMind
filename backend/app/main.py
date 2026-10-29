from fastapi import BackgroundTasks, Depends, FastAPI, File, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from pydantic import BaseModel, Field

from . import auth, auth_routes, compare as cmp, config, extract as ext, llm, prefs, qa, store, insights, visual, settings
from .auth_routes import admin_user, current_user

settings.load()
auth.init()
auth.end_all_sessions()  # a restart always lands on the sign-in page
store.recover()

app = FastAPI(title="DocMind API", version="1.0")
# The browser talks to the Next.js proxy (same origin); CORS only matters for direct API use. Credentials are
# deliberately not allowed cross-origin.
app.add_middleware(CORSMiddleware, allow_origins=config.CORS_ORIGINS, allow_methods=["*"], allow_headers=["*"])
app.include_router(auth_routes.router)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    resp = await call_next(request)
    resp.headers.setdefault("X-Content-Type-Options", "nosniff")
    resp.headers.setdefault("X-Frame-Options", "DENY")
    resp.headers.setdefault("Referrer-Policy", "no-referrer")
    resp.headers.setdefault("Cache-Control", "no-store" if request.url.path.startswith("/api/auth") else "private, no-cache")
    return resp


ALLOWED = {"pdf", "png", "jpg", "jpeg", "bmp", "tiff", "tif", "webp", "xps", "epub"}


def _own(doc_id: str, user: dict) -> dict:
    """Returns the document's metadata, or 404 when it doesn't exist or belongs to someone else."""
    m = store.get_meta(doc_id)
    if not m or m.get("owner") != user["id"]:
        raise HTTPException(404, "Document not found")
    return m


def _public(m: dict) -> dict:
    return {k: v for k, v in m.items() if k != "owner"}


def _history(h: list[dict] | None) -> list[dict]:
    return [{"q": str(t.get("q", "")), "a": str(t.get("a", ""))} for t in (h or [])[-8:] if isinstance(t, dict)]


class AskReq(BaseModel):
    question: str = Field(min_length=1, max_length=4000)
    doc_ids: list[str] = Field(max_length=50)
    top_k: int = Field(6, ge=1, le=20)
    history: list[dict] | None = None


class CompareAskReq(BaseModel):
    a: str
    b: str
    question: str = Field(min_length=1, max_length=4000)
    history: list[dict] | None = None


class VisualAskReq(BaseModel):
    question: str = Field(min_length=1, max_length=4000)


class ExtractReq(BaseModel):
    doc_id: str
    pages: list[int] | None = None
    schema_: dict[str, str] | None = None
    mode: str = "invoice"


class SettingsReq(BaseModel):
    llm_base_url: str | None = None
    llm_model: str | None = None
    llm_api_key: str | None = None
    llm_vision: bool | None = None
    llm_disable: bool | None = None
    min_evidence: float | None = None
    max_upload_mb: int | None = None


class TestReq(BaseModel):
    base_url: str = ""
    api_key: str | None = None


class CompareReq(BaseModel):
    a: str
    b: str


@app.get("/api/health")
def health():
    return {"ok": True}


@app.get("/api/status")
def status(_: dict = Depends(current_user)):
    try:
        import faiss  # noqa
        faiss_ok = True
    except ImportError:
        faiss_ok = False
    ocr_engine = "rapidocr" if _has("rapidocr_onnxruntime") else ("tesseract" if _has("pytesseract") else
                                                                  ("vlm" if llm.available() else "none"))
    return {"llm": llm.info(), "ocr": ocr_engine, "vector_backend": "faiss" if faiss_ok else "numpy", "max_upload_mb": config.MAX_UPLOAD_MB}


def _has(mod):
    import importlib.util
    return importlib.util.find_spec(mod) is not None


@app.get("/api/documents")
def documents(user: dict = Depends(current_user)):
    prefs.purge_expired(user["id"])  # honours the user's "auto-delete files after" setting
    return [_public(store.backfill(m)) for m in store.list_docs(user["id"])]


def _kind(name: str) -> str:
    e = name.rsplit(".", 1)[-1].lower() if "." in name else ""
    return "PDF" if e == "pdf" else "TIFF" if e in ("tif", "tiff") else "Images" if e in ("png", "jpg", "jpeg", "bmp", "webp") else "Others"


@app.get("/api/dashboard")
def dashboard(user: dict = Depends(current_user)):
    """Everything the dashboard charts, KPI cards, storage meter and activity feed show, for this user only."""
    from datetime import datetime, timedelta, timezone
    docs = [store.backfill(m) for m in store.list_docs(user["id"])]
    ready = [d for d in docs if d.get("status") == "ready"]
    now = datetime.now(timezone.utc)
    day0 = (now - timedelta(days=13)).date()

    def when(d):
        return datetime.fromisoformat(d["created"])

    def stat(d, k):
        return (d.get("stats") or {}).get(k, 0)

    metrics = {"documents": lambda d: 1, "pages": lambda d: stat(d, "indexed_pages"),
               "tables": lambda d: stat(d, "tables"), "figures": lambda d: stat(d, "figures")}
    def counted(k, d):  # documents count from upload; the other metrics only once indexing finished
        return k == "documents" or d.get("status") == "ready"

    recent = [d for d in docs if when(d) >= now - timedelta(days=7)]
    week = {k: sum(f(d) for d in recent if counted(k, d)) for k, f in metrics.items()}
    total = {k: sum(f(d) for d in docs if counted(k, d)) for k, f in metrics.items()}
    series = {k: [0] * 14 for k in metrics}  # per day, oldest first, last 14 days
    for d in docs:
        i = (when(d).date() - day0).days
        if 0 <= i < 14:
            for k, f in metrics.items():
                if counted(k, d):
                    series[k][i] += f(d)
    types = {"PDF": 0, "Images": 0, "TIFF": 0, "Others": 0}
    for d in docs:
        types[_kind(d["name"])] += 1
    counts = [d.get("num_pages", 0) for d in ready]
    nbins = min(8, max(5, -(-max(counts, default=0) // 5)))  # bins of 5 pages: 1-5, 6-10, ...; the last one is open-ended
    pages = []
    for i in range(nbins):
        lo, hi = i * 5 + 1, i * 5 + 5
        last = i == nbins - 1
        pages.append({"label": f"{lo}+" if last and max(counts, default=0) > hi else f"{lo}-{hi}",
                      "count": sum(1 for n in counts if n >= lo and (last or n <= hi))})
    quota = config.STORAGE_QUOTA_MB * 1048576
    return {"total": total, "week": week, "series": series, "types": types, "page_buckets": pages,
            "content": {"pages": total["pages"], "tables": total["tables"], "figures": total["figures"]},
            "storage": {"used": store.used_bytes(user["id"]), "quota": quota},
            "events": sorted(auth.recent_events(user["id"], 15) + (auth.security_events(user["id"])
                                                                   if prefs.get(user["id"])["n_security"] else []),
                             key=lambda e: -e["ts"])[:15]}


@app.get("/api/prefs")
def get_prefs(user: dict = Depends(current_user)):
    return prefs.get(user["id"])


@app.put("/api/prefs")
def put_prefs(body: dict, user: dict = Depends(current_user)):
    return prefs.save(user["id"], body)


@app.post("/api/documents")
async def upload(bg: BackgroundTasks, file: UploadFile = File(...), user: dict = Depends(current_user)):
    ext_ = (file.filename or "").rsplit(".", 1)[-1].lower()
    if ext_ not in ALLOWED:
        raise HTTPException(400, f"Unsupported file type .{ext_}")
    limit = config.MAX_UPLOAD_MB * 1024 * 1024
    buf = bytearray()
    while chunk := await file.read(1024 * 1024):  # stop early instead of buffering an oversized upload
        buf += chunk
        if len(buf) > limit:
            raise HTTPException(413, "File too large")
    content = bytes(buf)
    if not content:
        raise HTTPException(400, "Empty file")
    if config.STORAGE_QUOTA_MB and store.used_bytes(user["id"]) + len(content) > config.STORAGE_QUOTA_MB * 1048576:
        raise HTTPException(413, "Storage is full. Delete some documents to free up space.")
    meta = store.create(file.filename, content, user["id"])
    bg.add_task(store.process, meta["id"])
    return _public(meta)


@app.get("/api/documents/{doc_id}")
def document(doc_id: str, user: dict = Depends(current_user)):
    return _public(_own(doc_id, user))


@app.delete("/api/documents/{doc_id}")
def remove(doc_id: str, user: dict = Depends(current_user)):
    _own(doc_id, user)
    store.delete(doc_id)
    return {"ok": True}


@app.get("/api/documents/{doc_id}/pages/{page}/image")
def page_image(doc_id: str, page: int, user: dict = Depends(current_user)):
    _own(doc_id, user)
    img = store.page_image(doc_id, page)
    if not img:
        raise HTTPException(404)
    return Response(img, media_type="image/png")


@app.get("/api/documents/{doc_id}/pages/{page}")
def page_info(doc_id: str, page: int, user: dict = Depends(current_user)):
    _own(doc_id, user)
    d = store.load(doc_id)
    if not d or not 1 <= page <= len(d["pages"]):
        raise HTTPException(404)
    return d["pages"][page - 1]


@app.post("/api/ask")
def ask(req: AskReq, user: dict = Depends(current_user)):
    if not req.doc_ids:
        raise HTTPException(400, "Select at least one document")
    for d in req.doc_ids:
        _own(d, user)
    p = prefs.get(user["id"])
    res = qa.ask(req.question, req.doc_ids, req.top_k, _history(req.history), prefs.style_hint(p),
                 steps=p["answer_mode"] == "analytical", followups=p["followups"])
    auth.log_event(user["id"], "ask", "Q&A session", f"“{req.question[:80]}”")
    return res


@app.post("/api/extract")
def extract(req: ExtractReq, user: dict = Depends(current_user)):
    _own(req.doc_id, user)
    try:
        res = ext.extract(req.doc_id, req.pages, req.schema_, req.mode)
        auth.log_event(user["id"], "extract", "Data extracted", (store.get_meta(req.doc_id) or {}).get("name", ""))
        return res
    except KeyError:
        raise HTTPException(404, "Document not ready")


@app.post("/api/compare")
def compare(req: CompareReq, user: dict = Depends(current_user)):
    _own(req.a, user), _own(req.b, user)
    try:
        res = cmp.compare(req.a, req.b)
        auth.log_event(user["id"], "compare", "Documents compared", " vs ".join((store.get_meta(i) or {}).get("name", "") for i in (req.a, req.b)))
        return res
    except KeyError:
        raise HTTPException(404, "Document not ready")


@app.post("/api/compare/ask")
def compare_ask(req: CompareAskReq, user: dict = Depends(current_user)):
    _own(req.a, user), _own(req.b, user)
    try:
        return cmp.ask(req.a, req.b, req.question, _history(req.history))
    except KeyError:
        raise HTTPException(404, "Document not ready")


@app.get("/api/documents/{doc_id}/overview")
def overview(doc_id: str, refresh: bool = False, user: dict = Depends(current_user)):
    _own(doc_id, user)
    if not store.load(doc_id):
        raise HTTPException(404, "Document not ready")
    if not prefs.get(user["id"])["ai_summaries"]:  # AI summaries turned off in Settings
        return insights.basic(doc_id, refresh)
    return insights.get(doc_id, refresh)


@app.get("/api/settings")
def get_settings(_: dict = Depends(admin_user)):
    return settings.get()


@app.put("/api/settings")
def put_settings(req: SettingsReq, _: dict = Depends(admin_user)):
    return settings.save(req.model_dump())


@app.post("/api/settings/test")
def test_settings(req: TestReq, _: dict = Depends(admin_user)):
    return settings.test(req.base_url, req.api_key)


def _fig(doc_id: str, page: int, idx: int, user: dict):
    _own(doc_id, user)
    d = store.load(doc_id)
    if not d:
        raise HTTPException(404, "Document not ready")
    for f in visual.list_figures(d["pages"]):
        if f["page"] == page and f["index"] == idx:
            return d["meta"]["source"], f
    raise HTTPException(404, "Figure not found")


@app.get("/api/documents/{doc_id}/visuals")
def visuals(doc_id: str, user: dict = Depends(current_user)):
    _own(doc_id, user)
    d = store.load(doc_id)
    if not d:
        raise HTTPException(404, "Document not ready")
    return [{**f, "analysis": visual.cached(doc_id, f["page"], f["index"])} for f in visual.list_figures(d["pages"])]


@app.get("/api/documents/{doc_id}/visuals/{page}/{idx}/image")
def visual_image(doc_id: str, page: int, idx: int, user: dict = Depends(current_user)):
    src, f = _fig(doc_id, page, idx, user)
    return Response(visual.crop_png(doc_id, src, page, f["bbox"]), media_type="image/png")


@app.post("/api/documents/{doc_id}/visuals/{page}/{idx}/analyze")
def visual_analyze(doc_id: str, page: int, idx: int, user: dict = Depends(current_user)):
    src, f = _fig(doc_id, page, idx, user)
    res = visual.analyze(doc_id, src, f, force=True)
    auth.log_event(user["id"], "figures", "Figure analysed", f"Page {page}")
    return res


@app.post("/api/documents/{doc_id}/visuals/{page}/{idx}/ask")
def visual_ask(doc_id: str, page: int, idx: int, req: VisualAskReq, user: dict = Depends(current_user)):
    src, f = _fig(doc_id, page, idx, user)
    res = visual.analyze(doc_id, src, f)
    ctx = insights.context_for(doc_id, 2500)
    raw = llm.chat(f"Document context:\n{ctx}\n\nPage text:\n{store.page_text(doc_id, page)[:2000]}\n\n"
                   f"Figure analysis so far:\n{res.get('summary', '')}\n\nQuestion about this figure: {req.question}\n"
                   'Look at the image and reason step by step (read values, relate them to the document, compute if needed). '
                   'Reply as JSON: {"reasoning": [str], "answer": str}',
                   "Return only JSON.", images=[visual.crop_png(doc_id, src, page, f["bbox"])], json_mode=True, max_tokens=1200)
    data = llm.parse_json(raw)
    if data and data.get("answer"):
        return {"answer": str(data["answer"]), "reasoning": llm.as_list(data.get("reasoning")), "mode": "vlm"}
    return {"answer": (raw if raw and not data else None) or "Connect a vision model in Settings to ask questions about figures.\n\n" + res.get("summary", ""),
            "reasoning": [], "mode": "vlm" if raw else "basic"}
