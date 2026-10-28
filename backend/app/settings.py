"""Runtime-editable settings, persisted to DATA_DIR/settings.json and applied to `config`."""
import json
import os

import httpx

from . import config, llm

FIELDS = {
    "LLM_BASE_URL": str, "LLM_MODEL": str, "LLM_API_KEY": str,
    "LLM_VISION": bool, "LLM_DISABLE": bool, "MIN_EVIDENCE": float, "MAX_UPLOAD_MB": int,
}
_FILE = config.DATA_DIR / "settings.json"


def apply(values: dict) -> None:
    for k, t in FIELDS.items():
        if k in values and values[k] is not None:
            try:
                setattr(config, k, t(values[k]))
            except (TypeError, ValueError):
                pass
    llm._state.update(checked=0.0, base=None)


def load() -> None:
    try:
        apply(json.loads(_FILE.read_text()))
    except (FileNotFoundError, ValueError):
        pass


def get() -> dict:
    return {
        "llm_base_url": config.LLM_BASE_URL, "llm_model": config.LLM_MODEL,
        "llm_api_key_set": bool(config.LLM_API_KEY and config.LLM_API_KEY != "none"),
        "llm_vision": config.LLM_VISION, "llm_disable": config.LLM_DISABLE,
        "min_evidence": config.MIN_EVIDENCE, "max_upload_mb": config.MAX_UPLOAD_MB,
        "llm_connected": llm.available(), "llm_active_model": config.LLM_MODEL if llm.available() else None,
        "embeddings": config.EMBED_MODEL or "hashing (built-in)", "data_dir": str(config.DATA_DIR),
    }


def save(body: dict) -> dict:
    m = {"LLM_BASE_URL": body.get("llm_base_url"), "LLM_MODEL": body.get("llm_model"),
         "LLM_VISION": body.get("llm_vision"), "LLM_DISABLE": body.get("llm_disable"),
         "MIN_EVIDENCE": body.get("min_evidence"), "MAX_UPLOAD_MB": body.get("max_upload_mb")}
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
        models = [m["id"] for m in r.json().get("data", [])]
        return {"ok": True, "base_url": base, "models": models}
    except Exception as e:
        return {"ok": False, "base_url": base, "models": [], "error": str(e)[:200]}
