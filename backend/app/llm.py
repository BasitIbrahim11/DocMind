"""Optional LLM/VLM client over an OpenAI-compatible API. Everything degrades gracefully without it."""
import base64
import json
import re
import time

import httpx

from . import config

_state = {"checked": 0.0, "base": None}


def _base() -> str | None:
    if config.LLM_DISABLE:
        return None
    if config.LLM_BASE_URL:
        return config.LLM_BASE_URL.rstrip("/")
    if time.time() - _state["checked"] > 30:
        _state["checked"] = time.time()
        _state["base"] = None
        # localhost for native runs, host.docker.internal when running inside a container
        for host in ("localhost", "host.docker.internal"):
            try:
                r = httpx.get(f"http://{host}:11434/v1/models", timeout=1.5)
                if r.status_code == 200:
                    names = [m["id"] for m in r.json().get("data", [])]
                    if names:
                        if config.LLM_MODEL not in names:
                            vl = [n for n in names if "vl" in n.lower()]
                            config.LLM_MODEL = (vl or names)[0]
                        _state["base"] = f"http://{host}:11434/v1"
                        break
            except Exception:
                pass
    return _state["base"]


def available() -> bool:
    return _base() is not None


def info() -> dict:
    return {"available": available(), "model": config.LLM_MODEL if available() else None,
            "vision": config.LLM_VISION and available()}


def chat(prompt: str, system: str = "", images: list[bytes] | None = None,
         json_mode: bool = False, max_tokens: int = 1024) -> str | None:
    base = _base()
    if not base:
        return None
    content: list | str = prompt
    if images and config.LLM_VISION:
        content = [{"type": "text", "text": prompt}] + [
            {"type": "image_url",
             "image_url": {"url": "data:image/png;base64," + base64.b64encode(i).decode()}}
            for i in images]
    msgs = ([{"role": "system", "content": system}] if system else []) + [
        {"role": "user", "content": content}]
    body = {"model": config.LLM_MODEL, "messages": msgs, "temperature": 0, "max_tokens": max_tokens,
            "reasoning_effort": "none"}
    if json_mode:
        body["response_format"] = {"type": "json_object"}
    try:
        r = httpx.post(base + "/chat/completions", json=body, timeout=300,
                       headers={"Authorization": f"Bearer {config.LLM_API_KEY}"})
        if r.status_code == 400:  # some servers reject reasoning_effort / response_format
            body.pop("reasoning_effort", None)
            body.pop("response_format", None)
            r = httpx.post(base + "/chat/completions", json=body, timeout=300,
                           headers={"Authorization": f"Bearer {config.LLM_API_KEY}"})
        r.raise_for_status()
        out = r.json()["choices"][0]["message"]["content"] or ""
        return re.sub(r"<think>.*?</think>", "", out, flags=re.S).strip()
    except Exception as e:
        detail = getattr(getattr(e, "response", None), "text", "")[:300]
        print(f"[llm] chat failed: {type(e).__name__}: {e} {detail}", flush=True)
        return None


def parse_json(text: str | None) -> dict | None:
    if not text:
        return None
    m = re.search(r"\{.*\}", text, re.S)
    if not m:
        return None
    try:
        return json.loads(m.group(0))
    except Exception:
        return None
