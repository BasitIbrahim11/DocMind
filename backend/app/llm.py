"""Model access for the whole app: one facade over two backends — the local Qwen3-VL engine (transformers) and Ollama.

  * exactly one backend is active (config.BACKEND); switching frees the other one's VRAM first, so two models never
    compete for the same GPU
  * available() is cheap and never blocks, so callers choose a fallback instead of hanging on a model that isn't ready
  * status comes from real checks (weights on disk, GPU memory via NVML, Ollama's /api/version, /api/tags, /api/ps)
  * every failure is recorded and surfaced; chat() returns None instead of raising so features degrade gracefully
"""
import io
import json
import re
import threading
import time

from . import config, gpu, ollama
from . import engine as _engine
from .errors import ModelUnavailable

engine = _engine.engine
background = _engine.background  # marks model calls made inside the block as low priority

_switch = threading.RLock()
_last: dict = {"error": None, "state": None, "at": 0.0}  # the most recent failure of a real model call


def backend() -> str:
    return "ollama" if config.BACKEND == "ollama" else "local"


# ------------------------------------------------------------------ status

def state() -> dict:
    """The truth about the selected backend: {"backend", "model", "state", "usable", "detail", ...}.
    state: ready | idle | loading | downloading | missing | unreachable | not_installed | no_gpu | disabled | error"""
    b = backend()
    if config.LLM_DISABLE:
        return {"backend": b, "model": None, "state": "disabled", "usable": False, "detail": "AI is turned off (DOCMIND_LLM_DISABLE).", "vision": False}
    if b == "ollama":
        h = ollama.health()
        name = ollama.selected(h)
        m = next((x for x in h["models"] if x["name"] == name), None)
        out = {"backend": b, "model": name, "vision": bool(m and m["vision"]) and config.LLM_VISION, "url": config.OLLAMA_URL,
               "version": h["version"], "quantization": m and m["quantization"]}
        if not h["reachable"]:
            return {**out, "state": "unreachable", "usable": False, "detail": h["error"]}
        if not name or m is None:
            hint = f"Run: ollama pull {name or 'qwen3-vl:8b'}"
            return {**out, "state": "not_installed", "usable": False, "detail": f"{'Model ' + repr(name) if name else 'No vision model'} is not installed in Ollama. {hint}"}
        return {**out, "state": "ready" if m["loaded"] else "idle", "usable": True,
                "detail": "Loaded in GPU memory." if m["loaded"] else "Installed; Ollama loads it on first use (a few seconds)."}
    e = engine.info()
    out = {"backend": b, "model": config.MODEL_ID, "vision": config.LLM_VISION, "quantization": e["quantization"], "device": e["device"]}
    if not e["supported"]:
        return {**out, "state": "no_gpu", "usable": False, "detail": "No NVIDIA GPU detected (set DOCMIND_DEVICE=cpu to run on the CPU, very slowly)."}
    w = e["weights"]
    if e["state"] in ("downloading", "missing"):
        pct = f" ({round(w['progress'] * 100)}%)" if w.get("progress") is not None else ""
        return {**out, "state": e["state"], "usable": False, "progress": w.get("progress"), "download": w,
                "detail": f"Downloading the model weights{pct}…" if e["state"] == "downloading" else "The model weights are not downloaded yet."}
    if e["state"] == "error":
        return {**out, "state": "error", "usable": False, "detail": e["error"]}
    detail = {"ready": "Loaded in GPU memory.", "loading": "Loading into GPU memory…", "idle": "Weights on disk; loads on first use (about 10 s)."}[e["state"]]
    return {**out, "state": e["state"], "usable": e["state"] != "loading", "detail": detail}


def available() -> bool:
    """True when the selected backend can take a request now. Never blocks."""
    return state()["usable"]


def vision() -> bool:
    s = state()
    return s["usable"] and bool(s.get("vision"))


def info() -> dict:
    """Compact status for the UI (every signed-in user)."""
    s = state()
    recent = _last["error"] if time.time() - _last["at"] < 300 else None
    return {"available": s["usable"], "backend": s["backend"], "model": (s["model"] or "").split("/")[-1] or None, "state": s["state"],
            "detail": s["detail"], "vision": bool(s.get("vision")), "quantization": s.get("quantization"), "device": s.get("device"),
            "progress": s.get("progress"), "error": recent}


def overview() -> dict:
    """Everything the admin panel shows: both backends, GPU memory and who is using it."""
    h = ollama.health()
    e = engine.info()
    g = gpu.info(0)
    return {"active": backend(), "state": state(), "gpu": g,
            "local": {"model": config.MODEL_ID, "state": e["state"], "supported": e["supported"], "quantization": e["quantization"],
                      "device": e["device"], "error": e["error"], "weights": e["weights"], "vram_mb": e["process_mb"], "stats": e["stats"]},
            "ollama": {"url": config.OLLAMA_URL, "reachable": h["reachable"], "version": h["version"], "error": h["error"],
                       "models": h["models"], "selected": ollama.selected(h), "stats": {**ollama.stats, "seconds": round(ollama.stats["seconds"], 1)},
                       "vram_mb": sum(m["vram_mb"] for m in h["models"])}}


# ------------------------------------------------------------------ GPU arbitration and switching

def _prepare_local() -> None:
    """Gets the local engine ready, first handing back any VRAM Ollama is holding."""
    if engine.state == "ready":
        return
    with _switch:
        if engine.state == "ready":
            return
        if ollama.health()["loaded"]:
            freed = ollama.unload_all()
            if freed:
                print(f"[llm] freed Ollama's GPU memory ({', '.join(freed)}) before loading the local model", flush=True)
        engine.load()


def select(new_backend: str, ollama_model: str | None = None, ollama_url: str | None = None) -> dict:
    """Switches the active backend. The target is validated first; a broken target never replaces a working one.
    Raises ModelUnavailable with a user-facing message when the switch isn't possible."""
    if new_backend not in ("local", "ollama"):
        raise ValueError("backend must be 'local' or 'ollama'")
    with _switch:
        if new_backend == "ollama":
            old = (config.OLLAMA_URL, config.OLLAMA_MODEL)
            if ollama_url:
                config.OLLAMA_URL = ollama_url.rstrip("/")
            if ollama_model is not None:
                config.OLLAMA_MODEL = ollama_model
            ollama.invalidate()
            try:
                ollama.require()
            except ModelUnavailable:
                config.OLLAMA_URL, config.OLLAMA_MODEL = old
                ollama.invalidate()
                raise
            if engine.state in ("ready", "loading"):
                engine.unload()  # free VRAM before Ollama loads its model
            config.BACKEND = "ollama"
        else:
            if not engine.supported() and not config.LLM_DISABLE:
                raise ModelUnavailable("no_gpu", "No NVIDIA GPU detected, so the local model can't run.")
            if ollama.health()["loaded"]:
                ollama.unload_all()
            config.BACKEND = "local"
            if not engine.weights()["present"] and config.AUTO_DOWNLOAD:
                from . import downloader
                downloader.start(config.MODEL_ID)
    return state()


def load() -> dict:
    """Loads the active backend's model into VRAM now (admin action)."""
    if backend() == "ollama":
        ollama.load()
    else:
        _prepare_local()
    return state()


def unload() -> dict:
    """Frees the active backend's GPU memory."""
    if backend() == "ollama":
        ollama.unload_all()
    else:
        engine.unload()
    return state()


def start_background() -> None:
    """Startup work that must not delay requests: fetch missing weights, optionally preload the local model."""
    if config.LLM_DISABLE or backend() != "local" or not engine.supported():
        return
    from . import downloader
    if not engine.weights()["present"]:
        if config.AUTO_DOWNLOAD:
            downloader.start(config.MODEL_ID)
        return
    if config.PRELOAD:
        threading.Thread(target=lambda: _safely(_prepare_local), daemon=True, name="engine-preload").start()


def _safely(fn) -> None:
    try:
        fn()
    except Exception as e:
        print(f"[llm] {type(e).__name__}: {e}", flush=True)


# ------------------------------------------------------------------ inference

def chat(prompt: str, system: str = "", images: list[bytes] | None = None, json_mode: bool = False,
         max_tokens: int = 1024) -> str | None:
    """One completion. Returns None when the model can't answer (not ready, unreachable, timed out, failed)."""
    if not available():
        return None
    imgs = images if (images and config.LLM_VISION) else None
    try:
        if backend() == "ollama":
            out = ollama.chat(prompt, system, imgs, max_tokens, json_mode)
        else:
            _prepare_local()
            out = engine.generate(prompt, system, imgs, max_tokens, json_mode)
        _last.update(error=None, state=None)
        return re.sub(r"<think>.*?</think>", "", out, flags=re.S).strip() or None
    except ModelUnavailable as e:
        _last.update(error=str(e), state=e.state, at=time.time())
        print(f"[llm] {e.state}: {e}", flush=True)
    except Exception as e:  # never let a model failure take a request down
        _last.update(error=f"{type(e).__name__}: {e}"[:300], state="error", at=time.time())
        print(f"[llm] chat failed: {type(e).__name__}: {e}", flush=True)
    return None


def chat_json(prompt: str, system: str = "Return only JSON.", images: list[bytes] | None = None,
              max_tokens: int = 1024) -> dict | None:
    """chat() + parse. A malformed reply is retried once with a stricter instruction."""
    for attempt in range(2):
        raw = chat(prompt if not attempt else prompt + "\n\nYour previous reply was not valid JSON. Reply with one valid JSON object and nothing else.",
                   system, images, json_mode=True, max_tokens=max_tokens)
        data = parse_json(raw)
        if data is not None or raw is None:
            return data
    return None


def self_test() -> dict:
    """A real end-to-end generation: the model must read a word rendered into an image. Never raises."""
    from PIL import Image, ImageDraw, ImageFont
    im = Image.new("RGB", (420, 120), "white")
    ImageDraw.Draw(im).text((20, 30), "DOCMIND-42", fill="black", font=ImageFont.load_default(size=56))
    buf = io.BytesIO()
    im.save(buf, "PNG")
    s = state()
    if not s["usable"]:
        return {"ok": False, "backend": s["backend"], "state": s["state"], "error": s["detail"]}
    _last.update(error=None)
    t = time.time()
    out = chat("Read the text in the image. Reply with only that text.", images=[buf.getvalue()], max_tokens=24)
    dt = time.time() - t
    tps = ollama.stats["last_tps"] if backend() == "ollama" else engine.stats["last_tps"]
    return {"ok": out is not None, "backend": backend(), "model": s["model"], "answer": out, "vision_ok": bool(out and "DOCMIND42" in re.sub(r"[^A-Z0-9]", "", out.upper())),  # tolerate "DOC MIND-42" spacing
            "latency_s": round(dt, 1), "tokens_per_s": tps, "error": None if out is not None else _last["error"]}


# ------------------------------------------------------------------ output helpers

def as_list(v, limit: int | None = None) -> list[str]:
    """Models sometimes return a string (or a dict) where a list of strings was asked for; always give a clean list."""
    if v is None or v == "":
        items = []
    elif isinstance(v, str):
        items = [re.sub(r"^\d+[.)]\s+", "", ln.strip(" -•*\t")) for ln in v.splitlines() if ln.strip(" -•*\t")] or [v.strip()]
        if len(items) == 1 and items[0].count("?") > 1:  # "Q1? Q2? Q3?" on one line
            items = [q.strip() for q in re.split(r"(?<=\?)\s+", items[0]) if q.strip()]
    elif isinstance(v, dict):
        items = [f"{k}: {x}" for k, x in v.items()]
    elif isinstance(v, (list, tuple)):
        items = [x if isinstance(x, str) else (json.dumps(x, ensure_ascii=False) if isinstance(x, (dict, list)) else str(x)) for x in v if x not in (None, "")]
    else:
        items = [str(v)]
    return items[:limit] if limit else items


def parse_json(text: str | None) -> dict | None:
    if not text:
        return None
    text = re.sub(r"^```(?:json)?|```$", "", text.strip(), flags=re.M).strip()
    m = re.search(r"\{.*\}", text, re.S)
    if not m:
        return None
    try:
        return json.loads(m.group(0))
    except Exception:
        return None
