"""Runtime-editable, server-wide settings (administrators only), persisted to DATA_DIR/settings.json and applied to `config`."""
import json
import os
import re

from . import config, embeddings

FIELDS = {
    "BACKEND": str, "OLLAMA_URL": str, "OLLAMA_MODEL": str,
    "LLM_VISION": bool, "LLM_DISABLE": bool, "MIN_EVIDENCE": float, "MAX_UPLOAD_MB": int,
    "MAX_IMAGE_TOKENS": int, "OCR_ENGINE": str,
}
_FILE = config.DATA_DIR / "settings.json"
_LEGACY_KEYS = ("LLM_BASE_URL", "LLM_MODEL", "LLM_API_KEY")


def apply(values: dict) -> None:
    for k, t in FIELDS.items():
        if k in values and values[k] is not None:
            try:
                setattr(config, k, t(values[k]))
            except (TypeError, ValueError):
                pass
    config.OLLAMA_URL = config.OLLAMA_URL.rstrip("/")
    config.MAX_IMAGE_TOKENS = min(max(config.MAX_IMAGE_TOKENS, 256), 2048)
    if config.OCR_ENGINE not in ("auto", "rapidocr", "vlm"):
        config.OCR_ENGINE = "auto"
    if config.BACKEND not in ("local", "ollama"):
        config.BACKEND = "local"


def _migrate(stored: dict) -> dict:
    """v1/v2 stored a generic OpenAI-compatible endpoint (usually Ollama's /v1). Ollama is now a first-class backend, so a
    stored Ollama address becomes OLLAMA_URL / OLLAMA_MODEL (the active backend is not changed). Other generic endpoints are
    no longer supported and are dropped. The original file is kept as settings.v1.json."""
    if not any(k in stored for k in _LEGACY_KEYS):
        return stored
    backup = _FILE.with_name("settings.v1.json")
    if not backup.exists():
        backup.write_text(json.dumps(stored))
        os.chmod(backup, 0o600)  # may hold an API key
    kept = {k: v for k, v in stored.items() if k not in _LEGACY_KEYS}
    m = re.match(r"^(https?://(?:localhost|127\.0\.0\.1|host\.docker\.internal):1143[45])/v1/?$", str(stored.get("LLM_BASE_URL", "")))
    if m:
        kept.setdefault("OLLAMA_URL", m.group(1))
        if stored.get("LLM_MODEL"):
            kept.setdefault("OLLAMA_MODEL", stored["LLM_MODEL"])
        print("[settings] your Ollama endpoint is now the Ollama backend's URL and model (Settings → Model & GPU)", flush=True)
    elif stored.get("LLM_BASE_URL"):
        print("[settings] generic OpenAI-compatible endpoints are no longer supported; use the local model or Ollama", flush=True)
    _FILE.write_text(json.dumps(kept))
    return kept


def load() -> None:
    try:
        apply(_migrate(json.loads(_FILE.read_text())))
    except (FileNotFoundError, ValueError):
        pass


def get() -> dict:
    return {"llm_vision": config.LLM_VISION, "llm_disable": config.LLM_DISABLE, "min_evidence": config.MIN_EVIDENCE,
            "max_upload_mb": config.MAX_UPLOAD_MB, "max_image_tokens": config.MAX_IMAGE_TOKENS, "ocr_engine": config.OCR_ENGINE,
            "embeddings": embeddings.signature(), "data_dir": str(config.DATA_DIR)}


def persist(values: dict) -> None:
    """Applies and saves {CONFIG_KEY: value}. The file holds only what admins changed."""
    values = {k: v for k, v in values.items() if k in FIELDS and v is not None}
    apply(values)
    stored = {}
    try:
        stored = json.loads(_FILE.read_text())
    except (FileNotFoundError, ValueError):
        pass
    stored.update(values)
    tmp = _FILE.with_suffix(".tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        f.write(json.dumps(stored))
    os.replace(tmp, _FILE)


def save(body: dict) -> dict:
    persist({"LLM_VISION": body.get("llm_vision"), "LLM_DISABLE": body.get("llm_disable"), "MIN_EVIDENCE": body.get("min_evidence"),
             "MAX_UPLOAD_MB": body.get("max_upload_mb"), "MAX_IMAGE_TOKENS": body.get("max_image_tokens"), "OCR_ENGINE": body.get("ocr_engine")})
    return get()
