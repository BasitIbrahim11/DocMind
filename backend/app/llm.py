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
        # localhost for native runs; host.docker.internal when running inside a container (11435 is the optional
        # "host-ollama" bridge in docker-compose.yml, which lets a container reach an Ollama that only listens on 127.0.0.1)
        for host in ("localhost:11434", "host.docker.internal:11434", "host.docker.internal:11435"):
            try:
                r = httpx.get(f"http://{host}/v1/models", timeout=1.5)
                if r.status_code == 200:
                    names = [m["id"] for m in r.json().get("data", [])]
                    if names:
                        if config.LLM_MODEL not in names:  # best installed model: fast "instruct" vision > any vision > anything
                            vl = [n for n in names if "vl" in n.lower()]
                            fast = [n for n in vl if "instruct" in n.lower()]
                            config.LLM_MODEL = (fast or vl or names)[0]
                        _state["base"] = f"http://{host}/v1"
                        break
            except Exception:
                pass
    return _state["base"]


def available() -> bool:
    return _base() is not None


def info() -> dict:
    return {"available": available(), "model": config.LLM_MODEL if available() else None,
            "vision": config.LLM_VISION and available()}


def _skip_thinking() -> bool:
    if config.LLM_NO_THINK in ("1", "0"):
        return config.LLM_NO_THINK == "1"
    m = config.LLM_MODEL.lower()
    return "qwen3" in m and "instruct" not in m and "2507" not in m or "thinking" in m


_THINK_OFF = {"role": "assistant", "content": "<think>\n\n</think>\n\n"}


def _post(base: str, body: dict) -> httpx.Response:
    return httpx.post(base + "/chat/completions", json=body, timeout=300,
                      headers={"Authorization": f"Bearer {config.LLM_API_KEY}"})


def chat(prompt: str, system: str = "", images: list[bytes] | None = None,
         json_mode: bool = False, max_tokens: int = 1024, think: bool = False) -> str | None:
    """One chat completion. `max_tokens` is the budget for the *answer*; reasoning models get extra headroom on top.
    `think=True` lets a thinking model reason first (slower, better on hard multi-step questions)."""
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
    quick = not think and _skip_thinking()
    if quick:
        msgs = msgs + [_THINK_OFF]
    body = {"model": config.LLM_MODEL, "messages": msgs, "temperature": 0,
            "max_tokens": max_tokens + (600 if quick else config.LLM_THINK_TOKENS), "reasoning_effort": "none"}
    if json_mode:
        body["response_format"] = {"type": "json_object"}
    try:
        r = _post(base, body)
        if r.status_code == 400 and quick:  # this server doesn't accept the pre-filled assistant turn: think normally
            body["messages"] = msgs[:-1]
            body["max_tokens"] = max_tokens + config.LLM_THINK_TOKENS
            r = _post(base, body)
        if r.status_code == 400:  # some servers reject reasoning_effort / response_format / a large max_tokens
            body.pop("reasoning_effort", None)
            body.pop("response_format", None)
            r = _post(base, body)
            if r.status_code == 400:
                body["max_tokens"] = max_tokens
                r = _post(base, body)
        r.raise_for_status()
        choice = r.json()["choices"][0]
        out = choice["message"].get("content") or ""
        if not out.strip() and choice.get("finish_reason") == "length":
            # the model used its whole budget thinking: ask once more with a much larger one
            body["max_tokens"] = min(body["max_tokens"] * 3, 24000)
            r = _post(base, body)
            r.raise_for_status()
            out = r.json()["choices"][0]["message"].get("content") or ""
        return re.sub(r"<think>.*?</think>", "", out, flags=re.S).strip() or None
    except Exception as e:
        detail = getattr(getattr(e, "response", None), "text", "")[:300]
        print(f"[llm] chat failed: {type(e).__name__}: {e} {detail}", flush=True)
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
    m = re.search(r"\{.*\}", text, re.S)
    if not m:
        return None
    try:
        return json.loads(m.group(0))
    except Exception:
        return None
