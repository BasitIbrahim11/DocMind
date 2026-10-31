"""Backends: the Ollama client against a fake Ollama server, the llm facade's state/selection/GPU arbitration, the download
manager, and the admin model endpoints. No GPU or model weights needed."""
import base64
import io
import json

import httpx
import pytest
from PIL import Image

from app import config, downloader, llm, ollama
from app.errors import ModelUnavailable


class FakeOllama:
    """A tiny in-memory Ollama: /api/version /api/tags /api/ps /api/show /api/chat /api/generate."""

    def __init__(self, models=None, loaded=None, down=False):
        self.models = models if models is not None else {"qwen3-vl:8b": {"vision": True, "thinking": True}, "llama3.2:3b": {"vision": False, "thinking": False}}
        self.loaded = set(loaded or [])
        self.down = down
        self.chats: list[dict] = []
        self.unloaded: list[str] = []
        self.chat_status = 200

    def handler(self, req: httpx.Request) -> httpx.Response:
        if self.down:
            raise httpx.ConnectError("refused")
        path, body = req.url.path, (json.loads(req.content) if req.content else {})
        if path == "/api/version":
            return httpx.Response(200, json={"version": "0.40.11"})
        if path == "/api/tags":
            return httpx.Response(200, json={"models": [{"name": n, "size": 6_200_000_000, "details": {"family": "x", "parameter_size": "8B", "quantization_level": "Q4_K_M"}} for n in self.models]})
        if path == "/api/ps":
            return httpx.Response(200, json={"models": [{"name": n, "size_vram": 6_800_000_000} for n in self.loaded]})
        if path == "/api/show":
            m = self.models.get(body["model"])
            if m is None:
                return httpx.Response(404, json={"error": "not found"})
            caps = (["vision"] if m["vision"] else []) + (["thinking"] if m["thinking"] else []) + ["completion"]
            return httpx.Response(200, json={"capabilities": caps})
        if path == "/api/generate":
            if body.get("keep_alive") == 0:
                self.loaded.discard(body["model"])
                self.unloaded.append(body["model"])
            else:
                self.loaded.add(body["model"])
            return httpx.Response(200, json={"done": True})
        if path == "/api/chat":
            self.chats.append(body)
            if self.chat_status != 200:
                return httpx.Response(self.chat_status, json={"error": "model 'x' not found"})
            if body["model"] not in self.models:
                return httpx.Response(404, json={"error": "model not found"})
            self.loaded.add(body["model"])
            return httpx.Response(200, json={"message": {"role": "assistant", "content": '{"answer": "4"}'}, "eval_count": 7, "eval_duration": 100_000_000})
        return httpx.Response(404)


@pytest.fixture()
def fake(monkeypatch):
    f = FakeOllama()
    monkeypatch.setattr(ollama, "_http", lambda timeout=None: httpx.Client(base_url=config.OLLAMA_URL, transport=httpx.MockTransport(f.handler)))
    for k, v in (("BACKEND", "local"), ("OLLAMA_URL", "http://ollama.test:11434"), ("OLLAMA_MODEL", ""), ("LLM_DISABLE", False), ("LLM_VISION", True)):
        monkeypatch.setattr(config, k, v)
    ollama._caps.clear()
    ollama.invalidate()
    yield f
    ollama._caps.clear()
    ollama.invalidate()


# ------------------------------------------------------------------ Ollama client

def test_health_reports_models_capabilities_and_what_is_loaded(fake):
    fake.loaded = {"qwen3-vl:8b"}
    h = ollama.health(0)
    assert h["reachable"] and h["version"] == "0.40.11" and h["loaded"] == ["qwen3-vl:8b"]
    by = {m["name"]: m for m in h["models"]}
    assert by["qwen3-vl:8b"]["vision"] and by["qwen3-vl:8b"]["thinking"] and by["qwen3-vl:8b"]["vram_mb"] > 6000
    assert not by["llama3.2:3b"]["vision"] and not by["llama3.2:3b"]["loaded"]
    assert ollama.selected(h) == "qwen3-vl:8b"  # the first *vision* model, not the first model


def test_unreachable_server_gives_an_actionable_error(fake):
    fake.down = True
    h = ollama.health(0)
    assert not h["reachable"] and "Cannot connect to Ollama at http://ollama.test:11434" in h["error"]
    with pytest.raises(ModelUnavailable) as e:
        ollama.chat("hi")
    assert e.value.state == "unreachable"


def test_chat_prefills_an_empty_think_block_only_for_thinking_models(fake):
    ollama.chat("hello", system="be brief")
    body = fake.chats[-1]
    assert body["messages"][-1] == {"role": "assistant", "content": "<think>\n\n</think>\n\n"} and body["messages"][0]["role"] == "system"
    assert body["options"]["temperature"] == 0 and body["keep_alive"] == config.OLLAMA_KEEP_ALIVE
    monkey = pytest.MonkeyPatch()
    monkey.setattr(config, "OLLAMA_MODEL", "llama3.2:3b")
    try:
        ollama.chat("hello")
        assert fake.chats[-1]["messages"] == [{"role": "user", "content": "hello"}]
    finally:
        monkey.undo()


def test_chat_sends_downscaled_images_json_format_and_tracks_speed(fake):
    buf = io.BytesIO()
    Image.new("RGB", (4000, 3000), "white").save(buf, "PNG")
    out = ollama.chat("describe", imgs=[buf.getvalue()], json_mode=True, max_tokens=50)
    body = fake.chats[-1]
    sent = Image.open(io.BytesIO(base64.b64decode(body["messages"][-2]["images"][0])))
    assert sent.size[0] * sent.size[1] <= config.MAX_IMAGE_TOKENS * 1024 and body["format"] == "json" and body["options"]["num_predict"] == 50
    assert out == '{"answer": "4"}' and ollama.stats["last_tps"] == 70.0


def test_chat_maps_failures_to_clear_states(fake, monkeypatch):
    monkeypatch.setattr(config, "OLLAMA_MODEL", "missing:1b")
    with pytest.raises(ModelUnavailable) as e:
        ollama.chat("x")
    assert e.value.state == "not_installed" and "ollama pull missing:1b" in str(e.value)
    monkeypatch.setattr(config, "OLLAMA_MODEL", "qwen3-vl:8b")
    fake.chat_status = 500
    with pytest.raises(ModelUnavailable) as e:
        ollama.chat("x")
    assert e.value.state == "error"
    monkeypatch.setattr(ollama, "_http", lambda timeout=None: httpx.Client(base_url="http://x", transport=httpx.MockTransport(lambda r: (_ for _ in ()).throw(httpx.ReadTimeout("slow")))))
    ollama.invalidate()
    with pytest.raises(ModelUnavailable):
        ollama.chat("x")


def test_unload_all_frees_every_loaded_model(fake):
    fake.loaded = {"qwen3-vl:8b", "llama3.2:3b"}
    assert sorted(ollama.unload_all()) == ["llama3.2:3b", "qwen3-vl:8b"] and not fake.loaded


# ------------------------------------------------------------------ facade: status

def _local(monkeypatch, state="idle", present=True, downloading=False, supported=True, progress=None):
    monkeypatch.setattr(llm.engine, "info", lambda: {"state": state if present or state in ("loading", "ready", "error") else ("downloading" if downloading else "missing"),
                                                       "model": config.MODEL_ID, "quantization": "4bit" if state == "ready" else None, "device": "cuda" if state == "ready" else None,
                                                       "error": "boom" if state == "error" else None, "supported": supported, "process_mb": 0, "stats": {},
                                                       "weights": {"present": present, "downloading": downloading, "bytes": 5, "total": 10, "progress": progress, "error": None}})


@pytest.mark.parametrize("kw,state,usable", [
    (dict(state="ready"), "ready", True), (dict(state="idle"), "idle", True), (dict(state="loading"), "loading", False),
    (dict(state="idle", present=False, downloading=True, progress=0.27), "downloading", False),
    (dict(state="idle", present=False), "missing", False), (dict(state="error"), "error", False), (dict(supported=False), "no_gpu", False)])
def test_local_backend_state_matrix(fake, monkeypatch, kw, state, usable):
    _local(monkeypatch, **kw)
    s = llm.state()
    assert (s["state"], s["usable"], llm.available()) == (state, usable, usable)
    if state == "downloading":
        assert "27%" in s["detail"] and llm.info()["progress"] == 0.27


def test_ollama_backend_state_matrix(fake, monkeypatch):
    monkeypatch.setattr(config, "BACKEND", "ollama")
    assert llm.state()["state"] == "idle" and llm.available() and llm.vision()
    fake.loaded = {"qwen3-vl:8b"}
    ollama.invalidate()
    assert llm.state()["state"] == "ready"
    monkeypatch.setattr(config, "OLLAMA_MODEL", "nope:7b")
    assert llm.state()["state"] == "not_installed" and not llm.available() and "ollama pull nope:7b" in llm.state()["detail"]
    monkeypatch.setattr(config, "OLLAMA_MODEL", "llama3.2:3b")
    assert llm.state()["usable"] and not llm.vision()  # text-only model: usable, but no images are sent
    fake.down = True
    ollama.invalidate()
    assert llm.state()["state"] == "unreachable" and not llm.available()


def test_disabled_ai_is_reported_as_such(fake, monkeypatch):
    monkeypatch.setattr(config, "LLM_DISABLE", True)
    assert llm.state()["state"] == "disabled" and llm.chat("hi") is None


def test_chat_records_failures_and_returns_none(fake, monkeypatch):
    monkeypatch.setattr(config, "BACKEND", "ollama")
    fake.chat_status = 500
    assert llm.chat("hi") is None
    assert "Ollama error 500" in llm.info()["error"]
    fake.chat_status = 200
    assert llm.chat('{"x"}') == '{"answer": "4"}' and llm.info()["error"] is None  # recovers; the stale error clears


def test_chat_strips_think_blocks(fake, monkeypatch):
    monkeypatch.setattr(config, "BACKEND", "ollama")
    monkeypatch.setattr(ollama, "chat", lambda *a, **k: "<think>reasoning</think>The answer is 4.")
    assert llm.chat("2+2?") == "The answer is 4."


# ------------------------------------------------------------------ facade: switching and GPU arbitration

def test_switching_to_ollama_frees_the_local_models_vram_first(fake, monkeypatch):
    _local(monkeypatch, state="ready")
    monkeypatch.setattr(llm.engine, "state", "ready")
    calls = []
    monkeypatch.setattr(llm.engine, "unload", lambda: calls.append("unload-local"))
    s = llm.select("ollama", ollama_model="qwen3-vl:8b")
    assert config.BACKEND == "ollama" and config.OLLAMA_MODEL == "qwen3-vl:8b" and calls == ["unload-local"] and s["backend"] == "ollama"


def test_switching_to_local_frees_ollamas_vram_first(fake, monkeypatch):
    monkeypatch.setattr(config, "BACKEND", "ollama")
    fake.loaded = {"qwen3-vl:8b"}
    ollama.invalidate()
    _local(monkeypatch, state="idle")
    llm.select("local")
    assert config.BACKEND == "local" and fake.unloaded == ["qwen3-vl:8b"] and not fake.loaded


def test_a_broken_target_never_replaces_a_working_backend(fake, monkeypatch):
    _local(monkeypatch, state="ready")
    fake.down = True
    with pytest.raises(ModelUnavailable) as e:
        llm.select("ollama", ollama_url="http://other:11434")
    assert e.value.state == "unreachable" and config.BACKEND == "local" and config.OLLAMA_URL == "http://ollama.test:11434"  # rolled back
    fake.down = False
    ollama.invalidate()
    with pytest.raises(ModelUnavailable) as e:
        llm.select("ollama", ollama_model="not-installed:1b")
    assert e.value.state == "not_installed" and config.BACKEND == "local" and config.OLLAMA_MODEL == ""
    with pytest.raises(ValueError):
        llm.select("openai")


def test_local_cannot_be_selected_without_a_gpu(fake, monkeypatch):
    monkeypatch.setattr(config, "BACKEND", "ollama")
    monkeypatch.setattr(llm.engine, "supported", lambda: False)
    with pytest.raises(ModelUnavailable) as e:
        llm.select("local")
    assert e.value.state == "no_gpu" and config.BACKEND == "ollama"


def test_loading_the_local_model_first_hands_back_ollamas_vram(fake, monkeypatch):
    fake.loaded = {"qwen3-vl:8b"}
    ollama.invalidate()
    monkeypatch.setattr(llm.engine, "state", "idle")
    loaded = []
    monkeypatch.setattr(llm.engine, "load", lambda: loaded.append(sorted(fake.loaded)))
    llm._prepare_local()
    assert loaded == [[]] and fake.unloaded == ["qwen3-vl:8b"]  # Ollama's model was gone before the local load started


def test_self_test_runs_a_real_generation_and_checks_vision(fake, monkeypatch):
    monkeypatch.setattr(config, "BACKEND", "ollama")
    monkeypatch.setattr(ollama, "chat", lambda *a, **k: "DOCMIND-42")
    r = llm.self_test()
    assert r["ok"] and r["vision_ok"] and r["backend"] == "ollama" and r["latency_s"] >= 0
    monkeypatch.setattr(ollama, "chat", lambda *a, **k: "DOC MIND-42")
    assert llm.self_test()["vision_ok"] is True  # a spaced reading still proves the image was read
    monkeypatch.setattr(ollama, "chat", lambda *a, **k: "I see a cat")
    assert llm.self_test()["vision_ok"] is False
    fake.down = True
    ollama.invalidate()
    r = llm.self_test()
    assert r["ok"] is False and r["state"] == "unreachable"


# ------------------------------------------------------------------ download manager

def test_download_completeness_requires_every_shard(tmp_path, monkeypatch):
    from huggingface_hub import constants
    monkeypatch.setattr(constants, "HF_HUB_CACHE", str(tmp_path))
    repo = tmp_path / "models--acme--vl"
    snap = repo / "snapshots" / "abc"
    (repo / "refs").mkdir(parents=True)
    snap.mkdir(parents=True)
    (repo / "blobs").mkdir()
    (repo / "refs" / "main").write_text("abc")
    assert not downloader.complete("acme/vl")  # no config yet
    (snap / "config.json").write_text("{}")
    (snap / "model.safetensors.index.json").write_text(json.dumps({"weight_map": {"a": "m-1.safetensors", "b": "m-2.safetensors"}}))
    (repo / "blobs" / "b1").write_bytes(b"x" * 100)
    (snap / "m-1.safetensors").symlink_to(repo / "blobs" / "b1")
    (repo / "blobs" / "b2.incomplete").write_bytes(b"y" * 40)  # second shard still downloading: not linked into the snapshot yet
    assert not downloader.complete("acme/vl")
    st = downloader.status("acme/vl")
    assert not st["present"] and st["bytes"] == 140
    (snap / "m-2.safetensors").symlink_to(repo / "blobs" / "b1")
    assert downloader.complete("acme/vl") and downloader.status("acme/vl")["progress"] == 1.0
    assert downloader.complete(str(snap)) and downloader.start(str(snap)) is False  # a local folder never downloads


# ------------------------------------------------------------------ admin endpoints

@pytest.fixture()
def admin(client):
    """A signed-in administrator (a fresh account promoted directly in the database, independent of test order)."""
    from app import auth
    uid = client.get("/api/auth/me").json()["user"]["id"]
    with auth._db() as c:
        c.execute("UPDATE users SET role='admin' WHERE id=?", (uid,))
    assert client.get("/api/auth/me").json()["user"]["role"] == "admin"
    return client


def test_models_endpoint_reports_both_backends_and_gpu(admin, fake):
    j = admin.get("/api/models").json()
    assert j["active"] == "local" and j["ollama"]["reachable"] and [m["name"] for m in j["ollama"]["models"]] == ["qwen3-vl:8b", "llama3.2:3b"]
    assert j["local"]["model"] == config.MODEL_ID and "weights" in j["local"] and "gpu" in j


def test_select_endpoint_switches_persists_and_reports_conflicts(admin, fake, tmp_path, monkeypatch):
    from app import settings
    monkeypatch.setattr(settings, "_FILE", tmp_path / "settings.json")
    j = admin.post("/api/models/select", json={"backend": "ollama", "ollama_model": "qwen3-vl:8b"}).json()
    assert j["active"] == "ollama" and json.loads((tmp_path / "settings.json").read_text())["BACKEND"] == "ollama"
    fake.down = True
    ollama.invalidate()
    r = admin.post("/api/models/select", json={"backend": "ollama", "ollama_url": "http://elsewhere:11434"})
    assert r.status_code == 409 and "Cannot connect" in r.json()["detail"]
    assert admin.post("/api/models/select", json={"backend": "gpt"}).status_code == 422
    assert admin.post("/api/models/select", json={"backend": "ollama", "ollama_url": "file:///etc/passwd"}).status_code == 422
    fake.down = False
    ollama.invalidate()
    admin.post("/api/models/select", json={"backend": "local"})


def test_model_test_endpoint_reports_unavailable_models_honestly(admin, fake, monkeypatch):
    monkeypatch.setattr(config, "BACKEND", "ollama")
    fake.down = True
    ollama.invalidate()
    r = admin.post("/api/models/test").json()
    assert r["ok"] is False and r["state"] == "unreachable" and "Cannot connect" in r["error"]
