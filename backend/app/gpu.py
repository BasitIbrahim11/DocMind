"""GPU memory via NVML. Unlike torch.cuda.mem_get_info it never touches the CUDA context, so it can't block while a
model is loading, and it sees memory used by *other* processes (Ollama, other apps)."""
import threading
import time

_lock = threading.Lock()
# transformers' lazy module is not safe to import from two threads at once (one sees a half-built module: "cannot import name
# AutoProcessor"); the model preload and the embedder warm-up both start at boot, so every heavy import goes through this lock.
import_lock = threading.RLock()
_cache: dict = {"t": 0.0, "v": None}
_live: dict = {"t": 0.0, "v": None}
_nvml = {"ok": None}


def _init() -> bool:
    if _nvml["ok"] is None:
        try:
            import pynvml
            pynvml.nvmlInit()
            _nvml["ok"] = True
        except Exception:
            _nvml["ok"] = False
    return bool(_nvml["ok"])


def info(max_age: float = 1.0) -> dict | None:
    """{"name", "total_mb", "used_mb", "free_mb"} for GPU 0, or None without an NVIDIA GPU."""
    with _lock:
        if time.time() - _cache["t"] < max_age:
            return _cache["v"]
        v = None
        if _init():
            try:
                import pynvml
                h = pynvml.nvmlDeviceGetHandleByIndex(0)
                m = pynvml.nvmlDeviceGetMemoryInfo(h)
                name = pynvml.nvmlDeviceGetName(h)
                v = {"name": name.decode() if isinstance(name, bytes) else name, "total_mb": m.total // 1048576,
                     "used_mb": m.used // 1048576, "free_mb": m.free // 1048576}
            except Exception:
                v = None
        _cache.update(t=time.time(), v=v)
        return v


def _read(fn):
    """One NVML reading, or None when the driver or this GPU doesn't offer it (e.g. temperature on some virtual GPUs)."""
    try:
        return fn()
    except Exception:
        return None


def live(max_age: float = 0.5) -> dict:
    """Real-time readings of GPU 0 from NVML: {"available": True, "name", "driver", "total_mb", "used_mb", "utilization" (%), "temperature_c"},
    each reading None when it can't be read; or {"available": False, "reason"} without an NVIDIA GPU or driver."""
    with _lock:
        if time.time() - _live["t"] < max_age:
            return _live["v"]
    base = info(max_age)
    if base is None:
        v = {"available": False, "reason": "No NVIDIA GPU or driver was found (NVML is unavailable)."}
    else:
        import pynvml
        h = pynvml.nvmlDeviceGetHandleByIndex(0)
        drv = _read(pynvml.nvmlSystemGetDriverVersion)
        v = {"available": True, "name": base["name"], "driver": drv.decode() if isinstance(drv, bytes) else drv,
             "total_mb": base["total_mb"], "used_mb": base["used_mb"],
             "utilization": _read(lambda: pynvml.nvmlDeviceGetUtilizationRates(h).gpu),
             "temperature_c": _read(lambda: pynvml.nvmlDeviceGetTemperature(h, pynvml.NVML_TEMPERATURE_GPU))}
    with _lock:
        _live.update(t=time.time(), v=v)
    return v
