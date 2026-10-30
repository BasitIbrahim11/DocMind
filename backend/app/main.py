"""DocMind API entry point: wires middleware and routers."""
import logging
import threading
import time
import uuid
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse

from . import auth, auth_routes, config, routes_ai, routes_documents, routes_system, settings, store
from .engine import engine

log = logging.getLogger("docmind")

settings.load()
auth.init()
auth.end_all_sessions()  # a restart always lands on the sign-in page
store.recover()


def _idle_watchdog():
    while True:
        time.sleep(30)
        try:
            engine.maybe_unload_idle()
        except Exception:
            pass


@asynccontextmanager
async def lifespan(_: FastAPI):
    if config.PRELOAD and engine.supported() and not config.LLM_BASE_URL:
        engine.load_async()
    if config.IDLE_UNLOAD_S:
        threading.Thread(target=_idle_watchdog, daemon=True, name="engine-idle").start()
    yield


app = FastAPI(title="DocMind API", version="2.0", lifespan=lifespan,
              description="Multimodal document intelligence: Qwen3-VL, OCR, hybrid RAG.",
              docs_url="/api/docs" if config.API_DOCS else None, redoc_url=None, swagger_ui_oauth2_redirect_url=None,  # under /api so the UI proxy serves it too
              openapi_url="/api/openapi.json" if config.API_DOCS else None)
# The browser talks to the Next.js proxy (same origin); CORS only matters for direct API use. Credentials are
# deliberately not allowed cross-origin.
app.add_middleware(CORSMiddleware, allow_origins=config.CORS_ORIGINS, allow_methods=["*"], allow_headers=["*"])
app.add_middleware(GZipMiddleware, minimum_size=1024)
for r in (auth_routes.router, routes_system.router, routes_documents.router, routes_ai.router):
    app.include_router(r)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    t0 = time.perf_counter()
    resp = await call_next(request)
    resp.headers.setdefault("X-Content-Type-Options", "nosniff")
    resp.headers.setdefault("X-Frame-Options", "DENY")
    resp.headers.setdefault("Referrer-Policy", "no-referrer")
    resp.headers.setdefault("Cache-Control", "no-store" if request.url.path.startswith("/api/auth") else "private, no-cache")
    resp.headers["Server-Timing"] = f"app;dur={(time.perf_counter() - t0) * 1000:.0f}"
    return resp


@app.exception_handler(Exception)
async def unhandled(request: Request, exc: Exception):
    """Unexpected failures get a reference id instead of a stack trace; details stay in the server log."""
    ref = uuid.uuid4().hex[:8]
    log.exception("unhandled error %s on %s %s", ref, request.method, request.url.path)
    return JSONResponse({"detail": f"Something went wrong on the server (ref {ref})."}, status_code=500)
