"""Runtime-editable, server-wide settings (administrators only), persisted to DATA_DIR/settings.json and applied to `config`."""
import json
import os
import re

import httpx

from . import config, embeddings, llm
from .engine import engine

FIELDS = {
    "LLM_BASE_URL": str, "LLM_MODEL": str, "LLM_API_KEY": str,
    "LLM_VISION": bool, "LLM_DISABLE": bool, "MIN_EVIDENCE": float, "MAX_UPLOAD_MB": int,
    "MAX_IMAGE_TOKENS": int, "OCR_ENGINE": str,
}
_FILE = config.DATA_DIR / "settings.json"


def apply(values: dict) -> None:
    for k, t in FIELDS.items():
        if k in values and values[k] is not None:
            try:
                setattr(config, k, t(values[k]))
            except (TypeError, ValueError):
                pass
    config.MAX_IMAGE_TOKENS = min(max(config.MAX_IMAGE_TOKENS, 256), 2048)
    if config.OCR_ENGINE not in ("auto", "rapidocr", "vlm"):
        config.OCR_ENGINE = "auto"


def _migrate(stored: dict) -> dict:
    """v1 auto-detected Ollama and saved its address; v2 runs Qwen3-VL locally. A stored Ollama default would silently
    override the local model, so it's removed (the original file is kept as settings.v1.json). A deliberately
    configured remote server (any other URL) is left alone."""
    legacy = re.compile(r"^https?://(localhost|127\.0\.0\.1|host\.docker\.internal):1143[45]/v1/?$")
    if not legacy.match(str(stored.get("LLM_BASE_URL", ""))):
        return stored
    backup = _FILE.with_name("settings.v1.json")
    if not backup.exists():
        backup.write_text(json.dumps(stored))
        os.chmod(backup, 0o600)  # may hold an API key
    kept = {k: v for k, v in stored.items() if k not in ("LLM_BASE_URL", "LLM_MODEL")}
    _FILE.write_text(json.dumps(kept))
    print("[settings] removed the legacy Ollama endpoint; DocMind now uses the local Qwen3-VL model", flush=True)
    return kept


def load() -> None:
    try:
        apply(_migrate(json.loads(_FILE.read_text())))
    except (FileNotFoundError, ValueError):
        pass


def get() -> dict:
    return {
        "llm_base_url": config.LLM_BASE_URL, "llm_model": config.LLM_MODEL,
        "llm_api_key_set": bool(config.LLM_API_KEY and config.LLM_API_KEY != "none"),
        "llm_vision": config.LLM_VISION, "llm_disable": config.LLM_DISABLE,
        "min_evidence": config.MIN_EVIDENCE, "max_upload_mb": config.MAX_UPLOAD_MB,
        "max_image_tokens": config.MAX_IMAGE_TOKENS, "ocr_engine": config.OCR_ENGINE,
        "model": llm.info(), "engine": engine.info(),
        "embeddings": embeddings.signature(), "data_dir": str(config.DATA_DIR),
    }


def save(body: dict) -> dict:
    m = {"LLM_BASE_URL": body.get("llm_base_url"), "LLM_MODEL": body.get("llm_model"),
         "LLM_VISION": body.get("llm_vision"), "LLM_DISABLE": body.get("llm_disable"),
         "MIN_EVIDENCE": body.get("min_evidence"), "MAX_UPLOAD_MB": body.get("max_upload_mb"),
         "MAX_IMAGE_TOKENS": body.get("max_image_tokens"), "OCR_ENGINE": body.get("ocr_engine")}
    if body.get("llm_api_key"):  # only overwrite when a new key was typed
        m["LLM_API_KEY"] = body["llm_api_key"]
    m = {k: v for k, v in m.items() if v is not None}
    apply(m)
    stored = {}
    try:
        stored = json.loads(_FILE.read_text())
    except (FileNotFoundError, ValueError):
        pass
    stored.update(m)
    tmp = _FILE.with_suffix(".tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)  # holds the API key
    with os.fdopen(fd, "w") as f:
        f.write(json.dumps(stored))
    os.replace(tmp, _FILE)
    return get()


def test(base_url: str, api_key: str | None) -> dict:
    """Probe an OpenAI-compatible endpoint and list its models."""
    base = (base_url or "http://localhost:11434/v1").rstrip("/")
    # never forward the stored key to an endpoint other than the configured one
    same = base == (config.LLM_BASE_URL or "").rstrip("/")
    key = api_key or (config.LLM_API_KEY if same and config.LLM_API_KEY != "none" else "none")
    try:
        r = httpx.get(base + "/models", timeout=5, headers={"Authorization": f"Bearer {key}"})
        r.raise_for_status()
        return {"ok": True, "base_url": base, "models": [m["id"] for m in r.json().get("data", [])]}
    except Exception as e:
        return {"ok": False, "base_url": base, "models": [], "error": str(e)[:200]}
