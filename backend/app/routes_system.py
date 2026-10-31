"""Health, status, preferences, dashboard statistics and the administrator's model controls."""
import importlib.util
import threading
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from . import auth, config, downloader, embeddings, gpu, llm, prefs, resources, settings, store
from .auth_routes import admin_user, current_user
from .errors import ModelUnavailable

router = APIRouter(prefix="/api")


class SettingsReq(BaseModel):
    llm_vision: bool | None = None
    llm_disable: bool | None = None
    min_evidence: float | None = None
    max_upload_mb: int | None = Field(None, ge=1, le=2000)
    max_image_tokens: int | None = Field(None, ge=256, le=2048)
    ocr_engine: str | None = None


class SelectReq(BaseModel):
    backend: str = Field(pattern="^(local|ollama)$")
    ollama_model: str | None = Field(None, max_length=200)
    ollama_url: str | None = Field(None, max_length=300, pattern=r"^https?://")


def _has(mod: str) -> bool:
    return importlib.util.find_spec(mod) is not None


@router.get("/health")
def health():
    return {"ok": True}


@router.get("/status")
def status(_: dict = Depends(current_user)):
    """Cheap status for the whole UI (polled): model state from real checks, GPU memory, retrieval stack."""
    ocr = "rapidocr" if _has("rapidocr_onnxruntime") else ("vlm" if llm.vision() else "none")
    return {"llm": llm.info(), "ocr": ocr, "vector_backend": "faiss" if _has("faiss") else "numpy",
            "embeddings": embeddings.status(), "max_upload_mb": config.MAX_UPLOAD_MB, "gpu": gpu.info()}


@router.get("/resources")
def live_resources(_: dict = Depends(current_user)):
    """Measured GPU / CPU / RAM utilisation and the model using them (every signed-in user, like the GPU memory in /api/status; the UI polls this every couple of seconds)."""
    return resources.snapshot()


@router.get("/prefs")
def get_prefs(user: dict = Depends(current_user)):
    return prefs.get(user["id"])


@router.put("/prefs")
def put_prefs(body: dict, user: dict = Depends(current_user)):
    return prefs.save(user["id"], body)


# ------------------------------------------------------------------ administrator

@router.get("/settings")
def get_settings(_: dict = Depends(admin_user)):
    return settings.get()


@router.put("/settings")
def put_settings(req: SettingsReq, _: dict = Depends(admin_user)):
    return settings.save(req.model_dump())


@router.get("/models")
def models(_: dict = Depends(admin_user)):
    """Both backends, their real health, GPU memory and who is using it."""
    return llm.overview()


@router.post("/models/select")
def select_model(req: SelectReq, _: dict = Depends(admin_user)):
    """Switches the active backend (and the Ollama model). The target is validated first; the other backend's GPU memory is freed."""
    try:
        llm.select(req.backend, req.ollama_model, req.ollama_url)
    except ModelUnavailable as e:
        raise HTTPException(409, str(e))
    settings.persist({"BACKEND": config.BACKEND, "OLLAMA_URL": config.OLLAMA_URL, "OLLAMA_MODEL": config.OLLAMA_MODEL})
    return llm.overview()


def _background(fn):
    def run():
        try:
            fn()
        except Exception as e:
            print(f"[models] {type(e).__name__}: {e}", flush=True)
    threading.Thread(target=run, daemon=True, name="model-admin").start()


@router.post("/models/load")
def load_model(_: dict = Depends(admin_user)):
    """Loads the active model into GPU memory in the background; poll /api/models for progress."""
    _background(llm.load)
    return {"started": True}


@router.post("/models/unload")
def unload_model(_: dict = Depends(admin_user)):
    llm.unload()
    return llm.overview()


@router.post("/models/download")
def download_model(_: dict = Depends(admin_user)):
    """Starts (or resumes) the local model's weight download."""
    return {"started": downloader.start(config.MODEL_ID), **downloader.status(config.MODEL_ID)}


@router.post("/models/test")
def test_model(_: dict = Depends(admin_user)):
    """A real inference: the active model must read a word rendered in an image. Reports latency and tokens/s."""
    return llm.self_test()


# ------------------------------------------------------------------ dashboard

def _kind(name: str) -> str:
    e = name.rsplit(".", 1)[-1].lower() if "." in name else ""
    return "PDF" if e == "pdf" else "TIFF" if e in ("tif", "tiff") else "Images" if e in ("png", "jpg", "jpeg", "bmp", "webp") else "Others"


@router.get("/dashboard")
def dashboard(user: dict = Depends(current_user)):
    """Everything the dashboard charts, KPI cards, storage meter and activity feed show, for this user only."""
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
    events = auth.recent_events(user["id"], 15) + (auth.security_events(user["id"]) if prefs.get(user["id"])["n_security"] else [])
    return {"total": total, "week": week, "series": series, "types": types, "page_buckets": pages,
            "content": {"pages": total["pages"], "tables": total["tables"], "figures": total["figures"]},
            "storage": {"used": store.used_bytes(user["id"]), "quota": quota},
            "events": sorted(events, key=lambda e: -e["ts"])[:15]}
