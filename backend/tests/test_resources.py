"""Live resource readings are measured, and anything the machine can't report is None, never a made-up number."""
import psutil

from app import gpu, resources


def test_cpu_and_ram_are_the_machines_real_readings():
    s = resources.snapshot()
    assert 0 <= s["cpu"]["percent"] <= 100 and s["cpu"]["cores"] == psutil.cpu_count(logical=True)
    total = psutil.virtual_memory().total // 1048576
    assert s["ram"]["total_mb"] == total and 0 < s["ram"]["used_mb"] <= total
    assert set(s["model"]) >= {"backend", "model", "state", "available", "vram_mb"}


def test_a_machine_without_an_nvidia_gpu_reports_it_as_unavailable(monkeypatch):
    monkeypatch.setattr(gpu, "info", lambda max_age=1.0: None)
    gpu._live.update(t=0.0, v=None)
    g = gpu.live()
    assert g["available"] is False and "NVML" in g["reason"] and "utilization" not in g


def test_gpu_readings_that_nvml_cannot_give_are_none(monkeypatch):
    import types, sys
    boom = lambda *a, **k: (_ for _ in ()).throw(RuntimeError("not supported"))
    fake = types.SimpleNamespace(nvmlDeviceGetHandleByIndex=lambda i: 1, nvmlSystemGetDriverVersion=lambda: b"550.1", nvmlDeviceGetUtilizationRates=boom,
                                 nvmlDeviceGetTemperature=boom, NVML_TEMPERATURE_GPU=0)
    monkeypatch.setitem(sys.modules, "pynvml", fake)
    monkeypatch.setattr(gpu, "info", lambda max_age=1.0: {"name": "Test GPU", "total_mb": 1000, "used_mb": 400, "free_mb": 600})
    gpu._live.update(t=0.0, v=None)
    g = gpu.live()
    assert g["available"] and g["utilization"] is None and g["temperature_c"] is None and (g["used_mb"], g["total_mb"], g["driver"]) == (400, 1000, "550.1")
    gpu._live.update(t=0.0, v=None)
