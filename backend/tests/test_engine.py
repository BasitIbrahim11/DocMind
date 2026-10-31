"""Inference engine logic without model weights: scheduling, prompt trimming, image budget, OOM recovery."""
import io
import threading
import time
import types

import pytest
import torch
from PIL import Image

from app import config, engine as eng, gpu, images, llm
from app.errors import ModelUnavailable


def test_interactive_requests_overtake_queued_background_work():
    gate, order = eng._Gate(), []
    holder_in, release = threading.Event(), threading.Event()

    def holder():
        with gate.hold(interactive=False):
            holder_in.set()
            release.wait(2)

    def waiter(name, interactive):
        with gate.hold(interactive=interactive):
            order.append(name)

    t0 = threading.Thread(target=holder); t0.start(); holder_in.wait(2)
    bg = threading.Thread(target=waiter, args=("background", False)); bg.start(); time.sleep(0.1)
    fg = threading.Thread(target=waiter, args=("interactive", True)); fg.start(); time.sleep(0.1)
    release.set()
    for t in (t0, bg, fg):
        t.join(3)
    assert order == ["interactive", "background"]


def test_trim_keeps_the_question_and_output_format_at_the_end():
    prompt = "CONTEXT " * 5000 + "\n\nQuestion: what is X?\nReply as JSON: {...}"
    out = eng.Engine._trim(prompt, 8000)
    assert len(out) < len(prompt) and out.endswith("Question: what is X?\nReply as JSON: {...}") and "[... truncated ...]" in out
    assert eng.Engine._trim("short", 8000) == "short"


def test_images_are_downscaled_to_the_visual_token_budget():
    buf = io.BytesIO(); Image.new("RGB", (4000, 3000), "white").save(buf, "PNG")
    im = images.fit(buf.getvalue(), 1024)
    assert im.size[0] * im.size[1] <= 1024 * 32 * 32 and abs(im.size[0] / im.size[1] - 4 / 3) < 0.02
    small = io.BytesIO(); Image.new("RGB", (300, 200), "white").save(small, "PNG")
    assert images.fit(small.getvalue(), 1024).size == (300, 200)  # never upscaled


class _FakeProcessor:
    def apply_chat_template(self, msgs, tokenize, add_generation_prompt):
        return "|".join(str(m["content"]) for m in msgs) + "<assistant>"

    def __call__(self, text, images, return_tensors):
        self.last_text, self.last_images = text[0], images
        return types.SimpleNamespace(**{"input_ids": torch.ones(1, 10, dtype=torch.long)}, to=lambda dev: {"input_ids": torch.ones(1, 10, dtype=torch.long)})

    def decode(self, ids, **kw):
        return '"answer": "42"}'


class _FakeModel:
    device = "cpu"

    def __init__(self, fail_first=False):
        self.calls, self.fail_first = 0, fail_first

    def generate(self, **kw):
        self.calls += 1
        if self.fail_first and self.calls == 1:
            raise torch.OutOfMemoryError("CUDA out of memory")
        return torch.ones(1, 14, dtype=torch.long)


def _ready_engine(model):
    e = eng.Engine()
    e.model, e.processor, e.state = model, _FakeProcessor(), "ready"
    return e


def test_json_mode_prefills_the_opening_brace_and_restores_it():
    e = _ready_engine(_FakeModel())
    out = e.generate("give json", json_mode=True)
    assert e.processor.last_text.endswith("<assistant>{") and out == '{"answer": "42"}'
    assert llm.parse_json(out) == {"answer": "42"}
    assert e.stats["requests"] == 1 and e.stats["tokens"] == 4


def test_cuda_oom_is_retried_with_a_smaller_image_budget():
    e = _ready_engine(_FakeModel(fail_first=True))
    buf = io.BytesIO(); Image.new("RGB", (800, 800), "white").save(buf, "PNG")
    assert e.generate("describe", imgs=[buf.getvalue()], json_mode=True).startswith("{")
    assert e.model.calls == 2


def test_engine_is_unsupported_when_disabled(monkeypatch):
    monkeypatch.setattr(config, "LLM_DISABLE", True)
    assert eng.Engine().supported() is False and llm.available() is False and llm.chat("hi") is None


def test_parse_json_handles_fences_and_prose():
    assert llm.parse_json('Sure!\n```json\n{"a": 1}\n```') == {"a": 1}
    assert llm.parse_json("no json here") is None and llm.parse_json(None) is None
    assert llm.as_list("1. one\n2. two") == ["one", "two"] and llm.as_list({"k": "v"}) == ["k: v"]


def test_chat_json_retries_once_on_malformed_output(monkeypatch):
    replies = iter(["not json", '{"ok": true}'])
    monkeypatch.setattr(llm, "available", lambda: True)
    monkeypatch.setattr(llm, "chat", lambda *a, **k: next(replies))
    assert llm.chat_json("q") == {"ok": True}


@pytest.mark.parametrize("free_gb,expected", [(30, "none"), (11, "4bit")])
def test_quantization_is_chosen_from_free_vram(monkeypatch, free_gb, expected):
    e = eng.Engine()
    monkeypatch.setattr(config, "QUANT", "auto")
    monkeypatch.setattr(gpu, "info", lambda max_age=1.0: {"name": "X", "total_mb": 49152, "used_mb": 0, "free_mb": free_gb * 1024})
    assert e._choose_quant("cuda") == expected and e._choose_quant("cpu") == "none"


def test_engine_never_downloads_or_blocks_when_weights_are_missing(monkeypatch):
    e = eng.Engine()
    monkeypatch.setattr(config, "LLM_DISABLE", False)
    monkeypatch.setattr(e, "weights", lambda: {"present": False, "downloading": True, "bytes": 5, "total": 10, "progress": 0.5, "error": None})
    with pytest.raises(ModelUnavailable) as ex:
        e.generate("hi")
    assert ex.value.state == "downloading" and e.info()["state"] == "downloading" and e.state == "idle"
    monkeypatch.setattr(e, "weights", lambda: {"present": False, "downloading": False, "bytes": 0, "total": None, "progress": None, "error": None})
    with pytest.raises(ModelUnavailable) as ex:
        e.load()
    assert ex.value.state == "missing"


def test_loading_refuses_when_the_gpu_does_not_have_enough_free_memory(monkeypatch):
    """e.g. Ollama (or another app) is holding the VRAM: fail fast with the numbers instead of crashing mid-load."""
    e = eng.Engine()
    monkeypatch.setattr(config, "LLM_DISABLE", False)
    monkeypatch.setattr(config, "QUANT", "4bit")
    monkeypatch.setattr(config, "DEVICE", "cuda")
    monkeypatch.setattr(e, "weights", lambda: {"present": True, "downloading": False, "bytes": 1, "total": 1, "progress": 1.0, "error": None})
    monkeypatch.setattr(gpu, "info", lambda max_age=1.0: {"name": "X", "total_mb": 12288, "used_mb": 9000, "free_mb": 3000})
    with pytest.raises(ModelUnavailable) as ex:
        e.load()
    assert ex.value.state == "no_vram" and "2.9 GB" in str(ex.value) and "7.4 GB" in str(ex.value)
    assert e.state == "idle"  # nothing was half-loaded


def test_a_call_queued_behind_an_unload_fails_cleanly_instead_of_crashing():
    """Regression: switching backends unloads the model while background calls wait at the gate; they used to hit a None processor."""
    import threading
    e = _ready_engine(_FakeModel())
    result = {}

    def late_caller():
        try:
            e.generate("hi")
        except Exception as ex:  # noqa
            result["err"] = ex

    with e._gate.hold(interactive=True):  # a generation / unload is in progress
        t = threading.Thread(target=late_caller)
        t.start()
        time.sleep(0.15)  # the caller already passed its readiness check and is waiting at the gate
        e.model = e.processor = None
        e.state = "idle"
    t.join(3)
    assert isinstance(result.get("err"), ModelUnavailable) and result["err"].state == "idle"


def test_a_failed_load_is_reported_then_retried_after_the_cooldown(monkeypatch):
    e = eng.Engine()
    monkeypatch.setattr(e, "weights", lambda: {"present": True, "downloading": False})
    e.state, e.error, e.failed_at = "error", "ImportError: boom", time.time()
    assert e.info()["state"] == "error"
    e.failed_at = time.time() - eng.RETRY_AFTER_S - 1
    assert e.info()["state"] == "idle" and e.info()["error"] == "ImportError: boom"  # usable again: the next request retries the load

