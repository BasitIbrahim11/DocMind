"""Local Qwen3-VL inference engine (Hugging Face transformers).

Memory/performance strategy for consumer GPUs:
  * 4-bit NF4 weights for the language model (vision tower and lm_head stay in bf16) when VRAM is under ~22 GB free
  * images are downscaled to a fixed visual-token budget before they reach the processor
  * prompts are trimmed to a token budget, keeping the question and output instructions intact
  * one generation at a time; interactive requests (Q&A) overtake queued background work (indexing, figure analysis)
  * CUDA OOM is caught, the cache is cleared and the request retried once with smaller images

The engine never downloads weights and never blocks callers waiting for something that isn't coming: a missing or
still-downloading model raises ModelUnavailable immediately (see downloader.py for the download itself).
"""
import contextlib
import contextvars
import gc
import threading
import time

from . import config, downloader, gpu, images
from .errors import ModelUnavailable

_background = contextvars.ContextVar("docmind_background", default=False)
RETRY_AFTER_S = 30
NEED_MB = {"4bit": 7600, "8bit": 10800, "none": 17800}  # VRAM the weights + a working KV cache need


@contextlib.contextmanager
def background():
    """Marks model calls made inside the block as low priority (indexing, enrichment)."""
    tok = _background.set(True)
    try:
        yield
    finally:
        _background.reset(tok)


class _Gate:
    """A mutex where waiting interactive callers always go before background ones."""

    def __init__(self):
        self._cv = threading.Condition()
        self._busy = False
        self._interactive_waiting = 0

    @contextlib.contextmanager
    def hold(self, interactive: bool):
        with self._cv:
            if interactive:
                self._interactive_waiting += 1
            try:
                while self._busy or (not interactive and self._interactive_waiting):
                    self._cv.wait()
                self._busy = True
            finally:
                if interactive:
                    self._interactive_waiting -= 1
        try:
            yield
        finally:
            with self._cv:
                self._busy = False
                self._cv.notify_all()


class Engine:
    def __init__(self):
        self.model = None
        self.processor = None
        self.state = "idle"  # idle | loading | ready | error   (download progress is reported separately)
        self.error: str | None = None
        self.failed_at = 0.0
        self.quant = "none"
        self.device = "cpu"
        self.loaded_at = 0.0
        self.last_used = 0.0
        self.stats = {"requests": 0, "tokens": 0, "seconds": 0.0, "last_tps": 0.0}
        self._load_lock = threading.Lock()
        self._gate = _Gate()
        self._torch = None

    # ------------------------------------------------------------------ environment
    def _t(self):
        if self._torch is None:
            with gpu.import_lock:
                import torch
                self._torch = torch
        return self._torch

    def _pick_device(self) -> str | None:
        if config.DEVICE in ("cuda", "cpu"):
            return config.DEVICE
        return "cuda" if gpu.info() else None

    def supported(self) -> bool:
        """True when a model can run here at all (a GPU, or CPU explicitly requested). Does not load anything."""
        return not config.LLM_DISABLE and self._pick_device() is not None

    def _choose_quant(self, device: str) -> str:
        if config.QUANT in ("4bit", "8bit", "none"):
            return config.QUANT if device == "cuda" else "none"
        if device != "cuda":
            return "none"
        g = gpu.info(0)
        return "none" if g and g["free_mb"] >= 22 * 1024 else "4bit"

    def weights(self) -> dict:
        return downloader.status(config.MODEL_ID)

    # ------------------------------------------------------------------ lifecycle
    def load(self) -> None:
        with self._load_lock:
            if self.state == "ready":
                return
            w = self.weights()
            if not w["present"]:
                raise ModelUnavailable("downloading" if w["downloading"] else "missing",
                                       "The model weights are still downloading." if w["downloading"] else "The model weights are not downloaded yet.")
            device = self._pick_device()
            if device is None:
                raise ModelUnavailable("no_gpu", "No CUDA GPU detected. Set DOCMIND_DEVICE=cpu to run (slowly) on the CPU.")
            quant = self._choose_quant(device)
            g = gpu.info(0)
            if device == "cuda" and g and g["free_mb"] < NEED_MB[quant]:
                raise ModelUnavailable("no_vram", f"Only {g['free_mb'] / 1024:.1f} GB of GPU memory is free; the model needs about "
                                                  f"{NEED_MB[quant] / 1024:.1f} GB. Unload the other model or close GPU-heavy applications.")
            self.state, self.error = "loading", None
            try:
                with gpu.import_lock:
                    torch = self._t()
                    from transformers import AutoProcessor, BitsAndBytesConfig, Qwen3VLForConditionalGeneration
                self.device, self.quant = device, quant
                kw: dict = {"dtype": torch.bfloat16 if device == "cuda" else torch.float32}
                if quant in ("4bit", "8bit"):
                    kw["quantization_config"] = BitsAndBytesConfig(
                        load_in_4bit=quant == "4bit", load_in_8bit=quant == "8bit",
                        bnb_4bit_quant_type="nf4", bnb_4bit_compute_dtype=torch.bfloat16, bnb_4bit_use_double_quant=True,
                        llm_int8_skip_modules=["visual", "model.visual", "lm_head"])  # the vision tower is small; quantizing it hurts OCR
                kw["device_map"] = {"": 0} if device == "cuda" else {"": "cpu"}
                print(f"[engine] loading {config.MODEL_ID} ({quant}, {device})", flush=True)
                t0 = time.time()
                src = str(downloader.snapshot(config.MODEL_ID) or config.MODEL_ID)
                self.processor = AutoProcessor.from_pretrained(src)
                self.model = Qwen3VLForConditionalGeneration.from_pretrained(src, **kw).eval()
                self.loaded_at = self.last_used = time.time()
                self.state = "ready"
                print(f"[engine] ready in {time.time() - t0:.0f}s", flush=True)
            except Exception as e:
                self.model = self.processor = None
                self.state, self.error, self.failed_at = "error", f"{type(e).__name__}: {e}"[:400], time.time()
                print(f"[engine] load failed: {self.error}", flush=True)
                raise ModelUnavailable("error", self.error) from e

    def unload(self) -> None:
        with self._gate.hold(interactive=True), self._load_lock:
            self.model = self.processor = None
            self.state, self.error = "idle", None
            gc.collect()
            if self._torch is not None:
                try:
                    self._torch.cuda.empty_cache()
                except Exception:
                    pass

    def process_mb(self) -> int:
        """GPU memory held by this process's tensors (only meaningful while a model is loaded)."""
        if self.state != "ready" or self._torch is None:
            return 0
        try:
            return round(self._torch.cuda.memory_allocated() / 1048576)
        except Exception:
            return 0

    def info(self) -> dict:
        w = self.weights()
        failed = self.state == "error" and time.time() - self.failed_at < RETRY_AFTER_S  # an old failure is retried on the next request
        state = self.state if self.state in ("loading", "ready") or failed else \
            "downloading" if w["downloading"] else "idle" if w["present"] else "missing"
        return {"state": state, "model": config.MODEL_ID, "quantization": self.quant if self.state == "ready" else None,
                "device": self.device if self.state == "ready" else None, "error": self.error, "supported": self.supported(),
                "weights": w, "process_mb": self.process_mb(), "stats": {**self.stats, "seconds": round(self.stats["seconds"], 1)}}

    def maybe_unload_idle(self) -> None:
        if config.IDLE_UNLOAD_S and self.state == "ready" and time.time() - self.last_used > config.IDLE_UNLOAD_S:
            self.unload()

    # ------------------------------------------------------------------ inference
    @staticmethod
    def _trim(prompt: str, limit_chars: int, keep_tail: int = 3000) -> str:
        """Shortens the middle of an over-long prompt; the question and output format at the end are kept."""
        if len(prompt) <= limit_chars:
            return prompt
        tail = prompt[-keep_tail:]
        return prompt[:max(0, limit_chars - keep_tail)] + "\n[... truncated ...]\n" + tail

    def _inputs(self, prompt, system, imgs, json_mode, img_tokens):
        msgs = ([{"role": "system", "content": system}] if system else [])
        msgs.append({"role": "user", "content": [{"type": "image"} for _ in imgs] + [{"type": "text", "text": prompt}]})
        text = self.processor.apply_chat_template(msgs, tokenize=False, add_generation_prompt=True)
        if json_mode:
            text += "{"  # pre-filling the opening brace makes the model answer with a bare JSON object
        pil = [images.fit(i, img_tokens) for i in imgs]
        return self.processor(text=[text], images=pil or None, return_tensors="pt").to(self.model.device)

    def generate(self, prompt: str, system: str = "", imgs: list[bytes] | None = None, max_new_tokens: int = 1024,
                 json_mode: bool = False) -> str:
        if self.state != "ready":
            self.load()  # fast when the weights are on disk; raises ModelUnavailable otherwise (never downloads)
        torch = self._t()
        imgs = (imgs or [])[:config.MAX_IMAGES]
        img_tokens = config.MAX_IMAGE_TOKENS
        limit_chars = config.MAX_INPUT_TOKENS * 3 - len(imgs) * img_tokens * 3
        prompt = self._trim(prompt, max(4000, limit_chars))
        with self._gate.hold(interactive=not _background.get()):
            if self.model is None:  # unloaded (e.g. the admin switched backends) while this call was queued: never run on nothing,
                raise ModelUnavailable("idle", "The local model was unloaded; the request will be retried when it is needed again.")
            for attempt in range(3):
                try:
                    inputs = self._inputs(prompt, system, imgs, json_mode, img_tokens)
                    if inputs["input_ids"].shape[1] > config.MAX_INPUT_TOKENS and attempt < 2:
                        prompt = self._trim(prompt, int(len(prompt) * 0.7))  # still too long: cut harder and retry
                        continue
                    t0 = time.time()
                    with torch.inference_mode():
                        out = self.model.generate(**inputs, max_new_tokens=max_new_tokens, do_sample=False,
                                                  temperature=None, top_p=None, top_k=None)
                    new = out[0][inputs["input_ids"].shape[1]:]
                    text = self.processor.decode(new, skip_special_tokens=True, clean_up_tokenization_spaces=False)
                    dt = max(time.time() - t0, 1e-6)
                    self.stats["requests"] += 1
                    self.stats["tokens"] += len(new)
                    self.stats["seconds"] += dt
                    self.stats["last_tps"] = round(len(new) / dt, 1)
                    self.last_used = time.time()
                    return ("{" + text) if json_mode else text
                except torch.OutOfMemoryError:
                    inputs = out = None
                    gc.collect()
                    torch.cuda.empty_cache()
                    img_tokens = max(256, img_tokens // 2)  # retry with smaller images
                    imgs = imgs[:max(1, len(imgs) - 1)] if len(imgs) > 1 else imgs
                    print(f"[engine] CUDA OOM, retrying with {img_tokens} image tokens", flush=True)
            raise ModelUnavailable("no_vram", "The GPU ran out of memory. Lower the visual token budget or use fewer documents.")


engine = Engine()


if __name__ == "__main__":
    # python -m app.engine --download   fetch the weights (resumable) and exit
    # python -m app.engine              load the model and run a short generation (smoke test)
    import sys
    if "--download" in sys.argv:
        for mid in (config.MODEL_ID, config.EMBED_MODEL):
            if mid and mid != "hashing" and downloader.start(mid):
                while downloader.status(mid)["downloading"]:
                    s = downloader.status(mid)
                    print(f"{mid}: {s['bytes'] / 2 ** 30:.2f} / {(s['total'] or 0) / 2 ** 30:.2f} GiB", flush=True)
                    time.sleep(10)
            print(f"{mid}: {'complete' if downloader.complete(mid) else 'INCOMPLETE'}", flush=True)
        sys.exit(0 if downloader.complete(config.MODEL_ID) else 1)
    engine.load()
    print(engine.info())
    print(engine.generate("Reply with the single word: ready", max_new_tokens=8))
