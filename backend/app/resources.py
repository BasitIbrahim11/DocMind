"""Live hardware readings for Settings → AI Models: GPU (NVML), CPU and RAM (psutil), plus the model that is using them.
Every number is measured when asked for; a reading the machine can't provide is None and the UI says "Unavailable"."""
import threading
import time

import psutil

from . import gpu, llm

_cpu = {"t": 0.0, "v": None}
_lock = threading.Lock()
psutil.cpu_percent(None)  # the first call only starts the measurement window


def _cpu_percent() -> float | None:
    """CPU use since the previous reading. Readings closer than a second apart reuse the last value, so several browsers
    polling at once don't shrink the measurement window to noise."""
    with _lock:
        if _cpu["v"] is None or time.time() - _cpu["t"] >= 1.0:
            try:
                _cpu.update(t=time.time(), v=psutil.cpu_percent(None))
            except Exception:
                _cpu.update(t=time.time(), v=None)
        return _cpu["v"]


def _ram() -> dict | None:
    try:
        m = psutil.virtual_memory()
        return {"used_mb": (m.total - m.available) // 1048576, "total_mb": m.total // 1048576}
    except Exception:
        return None


def snapshot() -> dict:
    s = llm.state()
    g = gpu.live()
    vram = next((m["vram_mb"] for m in llm.ollama.health()["models"] if m["name"] == s["model"] and m["loaded"]), None) if s["backend"] == "ollama" \
        else (llm.engine.process_mb() or None)
    return {"time": time.time(), "gpu": g, "cpu": {"percent": _cpu_percent(), "cores": psutil.cpu_count(logical=True)}, "ram": _ram(),
            "model": {**llm.info(), "vram_mb": vram}}
