"""Ollama backend (native HTTP API). Health checks are real calls, not configuration echoes:
  /api/version  reachable?          /api/tags  which models are installed?
  /api/ps       what is loaded?     /api/show  does the model accept images?
Thinking-edition models (the plain qwen3-vl tags) ignore think=false and burn the token budget on hidden reasoning, so
they are called with an empty <think></think> block pre-filled: answers start immediately (7 tokens instead of 200+)."""
import base64
import threading
import time

import httpx

from . import config, images
from .errors import ModelUnavailable

_lock = threading.Lock()
_health: dict = {"t": 0.0, "v": None}
_caps: dict[str, dict] = {}  # model -> {"vision": bool, "thinking": bool}
_NO_THINK = {"role": "assistant", "content": "<think>\n\n</think>\n\n"}
stats = {"requests": 0, "tokens": 0, "seconds": 0.0, "last_tps": 0.0}


def _http(timeout: float | None = None) -> httpx.Client:
    return httpx.Client(base_url=config.OLLAMA_URL, timeout=httpx.Timeout(timeout or config.LLM_TIMEOUT, connect=3.0))


def _caps_of(name: str) -> dict:
    if name not in _caps:
        try:
            with _http(5) as c:
                r = c.post("/api/show", json={"model": name})
                r.raise_for_status()
                j = r.json()
            caps = j.get("capabilities") or []
            _caps[name] = {"vision": "vision" in caps or "clip" in str(j.get("model_info", {})).lower(), "thinking": "thinking" in caps}
        except Exception:
            return {"vision": False, "thinking": False}  # not cached: ask again next time
    return _caps[name]


def health(max_age: float = 3.0) -> dict:
    """{"reachable", "version", "models": [...], "loaded": [...], "error"} — cached for a few seconds."""
    with _lock:
        v = _health["v"]
        age = time.time() - _health["t"]
        if v is not None and v.get("url") == config.OLLAMA_URL and age < (max_age if v["reachable"] else max(max_age, 10.0)):
            return v  # an unreachable server is re-probed less often so a dead host can't slow every request
    v: dict = {"url": config.OLLAMA_URL, "reachable": False, "version": None, "models": [], "loaded": [], "error": None}
    try:
        with _http(4) as c:
            v["version"] = c.get("/api/version").json().get("version")
            v["reachable"] = True
            tags = c.get("/api/tags").json().get("models", [])
            ps = {m.get("name"): m for m in c.get("/api/ps").json().get("models", [])}
        for m in tags:
            d = m.get("details", {})
            loaded = ps.get(m["name"])
            v["models"].append({"name": m["name"], "size_gb": round(m.get("size", 0) / 1e9, 1), "family": d.get("family"),
                                "params": d.get("parameter_size"), "quantization": d.get("quantization_level"),
                                "vision": _caps_of(m["name"])["vision"], "thinking": _caps_of(m["name"])["thinking"], "loaded": bool(loaded),
                                "vram_mb": round((loaded or {}).get("size_vram", 0) / 1048576)})
        v["loaded"] = [m["name"] for m in v["models"] if m["loaded"]]
    except httpx.ConnectError:
        v["error"] = f"Cannot connect to Ollama at {config.OLLAMA_URL}. Is it running?"
    except Exception as e:
        v["error"] = f"{type(e).__name__}: {e}"[:200]
    with _lock:
        _health.update(t=time.time(), v=v)
    return v


def invalidate() -> None:
    with _lock:
        _health["t"] = 0.0


def selected(h: dict | None = None) -> str | None:
    """The configured model, or the first installed vision model when none is set."""
    h = h or health()
    if config.OLLAMA_MODEL:
        return config.OLLAMA_MODEL
    for m in h["models"]:
        if m["vision"]:
            return m["name"]
    return None


def require() -> str:
    """The model name to use, or ModelUnavailable explaining exactly what's wrong."""
    h = health()
    if not h["reachable"]:
        raise ModelUnavailable("unreachable", h["error"] or f"Cannot connect to Ollama at {config.OLLAMA_URL}.")
    name = selected(h)
    if not name:
        raise ModelUnavailable("not_installed", "Ollama has no vision model installed. Run: ollama pull qwen3-vl:8b")
    if name not in {m["name"] for m in h["models"]}:
        raise ModelUnavailable("not_installed", f"Model '{name}' is not installed in Ollama. Run: ollama pull {name}")
    return name


def chat(prompt: str, system: str = "", imgs: list[bytes] | None = None, max_tokens: int = 1024, json_mode: bool = False) -> str:
    name = require()
    msg: dict = {"role": "user", "content": prompt}
    if imgs:
        msg["images"] = [base64.b64encode(images.fit_png(i, config.MAX_IMAGE_TOKENS)).decode() for i in imgs[:config.MAX_IMAGES]]
    messages = ([{"role": "system", "content": system}] if system else []) + [msg]
    if _caps_of(name)["thinking"]:
        messages.append(_NO_THINK)
    body: dict = {"model": name, "stream": False, "keep_alive": config.OLLAMA_KEEP_ALIVE, "messages": messages,
                  "options": {"temperature": 0, "num_ctx": config.OLLAMA_NUM_CTX, "num_predict": max_tokens}}
    if json_mode:
        body["format"] = "json"
    try:
        with _http() as c:
            r = c.post("/api/chat", json=body)
            if r.status_code == 404:
                raise ModelUnavailable("not_installed", f"Model '{name}' is not installed in Ollama. Run: ollama pull {name}")
            r.raise_for_status()
            j = r.json()
    except httpx.TimeoutException as e:
        raise ModelUnavailable("timeout", f"Ollama did not answer within {config.LLM_TIMEOUT}s.") from e
    except httpx.ConnectError as e:
        invalidate()
        raise ModelUnavailable("unreachable", f"Cannot connect to Ollama at {config.OLLAMA_URL}.") from e
    except httpx.HTTPStatusError as e:
        raise ModelUnavailable("error", f"Ollama error {e.response.status_code}: {e.response.text[:200]}") from e
    n, ns = j.get("eval_count", 0), j.get("eval_duration", 0)
    stats["requests"] += 1
    stats["tokens"] += n
    stats["seconds"] += ns / 1e9
    stats["last_tps"] = round(n / (ns / 1e9), 1) if ns else 0.0
    invalidate()  # the model is loaded now; refresh /api/ps on the next health check
    return (j.get("message") or {}).get("content") or ""


def unload(name: str) -> None:
    """Asks Ollama to free a model's VRAM immediately."""
    with _http(10) as c:
        c.post("/api/generate", json={"model": name, "keep_alive": 0}).raise_for_status()
    invalidate()


def unload_all() -> list[str]:
    """Frees every model Ollama has loaded; returns their names. Quietly does nothing when Ollama isn't running."""
    h = health(0)
    freed = []
    for name in h["loaded"]:
        try:
            unload(name)
            freed.append(name)
        except Exception:
            pass
    if freed:  # VRAM is released asynchronously: wait briefly so callers see the memory as free
        for _ in range(20):
            if not health(0)["loaded"]:
                break
            time.sleep(0.25)
    return freed


def load(name: str | None = None) -> None:
    """Loads the model into VRAM now (an empty generation) so the first real request is fast."""
    name = name or require()
    try:
        with _http(config.LLM_TIMEOUT) as c:
            c.post("/api/generate", json={"model": name, "keep_alive": config.OLLAMA_KEEP_ALIVE, "prompt": ""}).raise_for_status()
    except httpx.TimeoutException as e:
        raise ModelUnavailable("timeout", f"Ollama did not load '{name}' within {config.LLM_TIMEOUT}s.") from e
    except httpx.ConnectError as e:
        raise ModelUnavailable("unreachable", f"Cannot connect to Ollama at {config.OLLAMA_URL}.") from e
    except httpx.HTTPStatusError as e:
        raise ModelUnavailable("error", f"Ollama could not load '{name}': {e.response.text[:200]}") from e
    invalidate()
