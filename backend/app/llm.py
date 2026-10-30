"""Model access for the whole app. Local Qwen3-VL by default; any OpenAI-compatible server when DOCMIND_LLM_BASE_URL is set.
Every function degrades to None / empty results when no model can run, so the rest of DocMind keeps working."""
import base64
import json
import re
import time

import httpx

from . import config
from . import engine as _engine

engine = _engine.engine
background = _engine.background  # marks model calls made inside the block as low priority

_failed_at = 0.0


def remote() -> bool:
    return bool(config.LLM_BASE_URL) and not config.LLM_DISABLE


def available() -> bool:
    if config.LLM_DISABLE:
        return False
    return True if remote() else engine.supported()


def vision() -> bool:
    return available() and config.LLM_VISION


def info() -> dict:
    if remote():
        return {"available": True, "mode": "remote", "model": config.LLM_MODEL or "remote model", "vision": config.LLM_VISION}
    e = engine.info()
    return {"available": available(), "mode": "local", "model": config.MODEL_ID.split("/")[-1], "vision": config.LLM_VISION,
            "state": e["state"], "quantization": e["quantization"], "device": e["device"], "error": e["error"]}


def _remote_chat(prompt, system, images, json_mode, max_tokens) -> str:
    content: list | str = prompt
    if images and config.LLM_VISION:
        content = [{"type": "text", "text": prompt}] + [
            {"type": "image_url", "image_url": {"url": "data:image/png;base64," + base64.b64encode(i).decode()}} for i in images]
    body = {"model": config.LLM_MODEL, "temperature": 0, "max_tokens": max_tokens, "reasoning_effort": "none",
            "messages": ([{"role": "system", "content": system}] if system else []) + [{"role": "user", "content": content}]}
    if json_mode:
        body["response_format"] = {"type": "json_object"}
    url = config.LLM_BASE_URL.rstrip("/") + "/chat/completions"
    hdr = {"Authorization": f"Bearer {config.LLM_API_KEY}"}
    r = httpx.post(url, json=body, headers=hdr, timeout=300)
    if r.status_code == 400:  # some servers reject the optional fields
        body.pop("response_format", None)
        body.pop("reasoning_effort", None)
        r = httpx.post(url, json=body, headers=hdr, timeout=300)
    r.raise_for_status()
    return r.json()["choices"][0]["message"].get("content") or ""


def chat(prompt: str, system: str = "", images: list[bytes] | None = None, json_mode: bool = False,
         max_tokens: int = 1024) -> str | None:
    """One completion. Returns None when no model is available or the call failed."""
    global _failed_at
    if not available() or time.time() - _failed_at < 60:  # don't hammer a model that just failed to load
        return None
    images = images if config.LLM_VISION else None
    try:
        out = _remote_chat(prompt, system, images, json_mode, max_tokens) if remote() else \
            engine.generate(prompt, system, images, max_tokens, json_mode)
        return re.sub(r"<think>.*?</think>", "", out, flags=re.S).strip() or None
    except Exception as e:
        if not remote() and engine.state == "error":  # the model itself can't load: back off instead of retrying every call
            _failed_at = time.time()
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
