"""Local Qwen3-VL inference engine (Hugging Face transformers).

Memory/performance strategy for consumer GPUs:
  * 4-bit NF4 weights for the language model (vision tower and lm_head stay in bf16) when VRAM is under ~22 GB free
  * images are downscaled to a fixed visual-token budget before they reach the processor
  * prompts are trimmed to a token budget, keeping the question and output instructions intact
  * one generation at a time; interactive requests (Q&A) overtake queued background work (indexing, figure analysis)
  * CUDA OOM is caught, the cache is cleared and the request retried once with smaller images
  * the model loads lazily on first use and can be freed after an idle period
"""
import contextlib
import contextvars
import gc
import io
import threading
import time

from . import config

_background = contextvars.ContextVar("docmind_background", default=False)
PATCH = 32  # pixels covered by one visual token (16 px patches, merged 2x2)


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
        self.state = "idle"  # idle | loading | ready | error | disabled
        self.error: str | None = None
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
            import torch
            self._torch = torch
        return self._torch

    def _pick_device(self) -> str | None:
        if config.DEVICE in ("cuda", "cpu"):
            return config.DEVICE
        return "cuda" if self._t().cuda.is_available() else None

    def supported(self) -> bool:
        """True when a model can run here at all (a GPU, or CPU explicitly requested). Does not load anything."""
        if config.LLM_DISABLE:
            return False
        try:
            return self._pick_device() is not None
        except Exception:  # torch / transformers not installed
            return False

    def _choose_quant(self, device: str) -> str:
        if config.QUANT in ("4bit", "8bit", "none"):
            return config.QUANT if device == "cuda" else "none"
        if device != "cuda":
            return "none"
        free, _ = self._t().cuda.mem_get_info()
        return "none" if free >= 22 * 1024 ** 3 else "4bit"

    # ------------------------------------------------------------------ lifecycle
    def load(self) -> None:
        with self._load_lock:
            if self.state == "ready":
                return
            self.state, self.error = "loading", None
            try:
                torch = self._t()
                from transformers import AutoProcessor, BitsAndBytesConfig, Qwen3VLForConditionalGeneration
                device = self._pick_device()
                if device is None:
                    raise RuntimeError("No CUDA GPU detected. Set DOCMIND_DEVICE=cpu to run (slowly) on the CPU.")
                self.device, self.quant = device, self._choose_quant(device)
                kw: dict = {"dtype": torch.bfloat16 if device == "cuda" else torch.float32}
                if self.quant in ("4bit", "8bit"):
                    kw["quantization_config"] = BitsAndBytesConfig(
                        load_in_4bit=self.quant == "4bit", load_in_8bit=self.quant == "8bit",
                        bnb_4bit_quant_type="nf4", bnb_4bit_compute_dtype=torch.bfloat16, bnb_4bit_use_double_quant=True,
                        llm_int8_skip_modules=["visual", "model.visual", "lm_head"])  # the vision tower is small; quantizing it hurts OCR
                kw["device_map"] = {"": 0} if device == "cuda" else {"": "cpu"}
                print(f"[engine] loading {config.MODEL_ID} ({self.quant}, {device})", flush=True)
                t0 = time.time()
                self.processor = AutoProcessor.from_pretrained(config.MODEL_ID)
                self.model = Qwen3VLForConditionalGeneration.from_pretrained(config.MODEL_ID, **kw).eval()
                self.loaded_at = self.last_used = time.time()
                self.state = "ready"
                print(f"[engine] ready in {time.time() - t0:.0f}s, VRAM {self.vram()['used_mb']} MB", flush=True)
            except Exception as e:
                self.model = self.processor = None
                self.state, self.error = "error", f"{type(e).__name__}: {e}"[:400]
                print(f"[engine] load failed: {self.error}", flush=True)
                raise

    def load_async(self) -> None:
        if self.state in ("loading", "ready"):
            return
        threading.Thread(target=lambda: self._swallow(self.load), daemon=True, name="engine-load").start()

    @staticmethod
    def _swallow(fn):
        try:
            fn()
        except Exception:
            pass

    def unload(self) -> None:
        with self._gate.hold(interactive=True), self._load_lock:
            self.model = self.processor = None
            self.state = "idle"
            gc.collect()
            try:
                self._t().cuda.empty_cache()
            except Exception:
                pass

    def vram(self) -> dict:
        try:
            torch = self._t()
            if torch.cuda.is_available():
                free, total = torch.cuda.mem_get_info()
                return {"used_mb": round((total - free) / 1048576), "total_mb": round(total / 1048576),
                        "process_mb": round(torch.cuda.memory_allocated() / 1048576), "gpu": torch.cuda.get_device_name(0)}
        except Exception:
            pass
        return {"used_mb": 0, "total_mb": 0, "process_mb": 0, "gpu": None}

    def info(self) -> dict:
        return {"state": self.state, "model": config.MODEL_ID, "quantization": self.quant if self.state == "ready" else None,
                "device": self.device if self.state == "ready" else None, "error": self.error, "supported": self.supported(),
                "vram": self.vram(), "stats": {**self.stats, "seconds": round(self.stats["seconds"], 1)}}

    def maybe_unload_idle(self) -> None:
        if config.IDLE_UNLOAD_S and self.state == "ready" and time.time() - self.last_used > config.IDLE_UNLOAD_S:
            self.unload()

    # ------------------------------------------------------------------ inference
    @staticmethod
    def _fit_image(png: bytes, max_tokens: int):
        from PIL import Image
        im = Image.open(io.BytesIO(png)).convert("RGB")
        budget = max_tokens * PATCH * PATCH
        w, h = im.size
        if w * h > budget:
            s = (budget / (w * h)) ** 0.5
            im = im.resize((max(PATCH, int(w * s)), max(PATCH, int(h * s))), Image.LANCZOS)
        return im

    @staticmethod
    def _trim(prompt: str, limit_chars: int, keep_tail: int = 3000) -> str:
        """Shortens the middle of an over-long prompt; the question and output format at the end are kept."""
        if len(prompt) <= limit_chars:
            return prompt
        tail = prompt[-keep_tail:]
        return prompt[:max(0, limit_chars - keep_tail)] + "\n[... truncated ...]\n" + tail

    def _inputs(self, prompt, system, images, json_mode, img_tokens):
        msgs = ([{"role": "system", "content": system}] if system else [])
        msgs.append({"role": "user", "content": [{"type": "image"} for _ in images] + [{"type": "text", "text": prompt}]})
        text = self.processor.apply_chat_template(msgs, tokenize=False, add_generation_prompt=True)
        if json_mode:
            text += "{"  # pre-filling the opening brace makes the model answer with a bare JSON object
        pil = [self._fit_image(i, img_tokens) for i in images]
        return self.processor(text=[text], images=pil or None, return_tensors="pt").to(self.model.device)

    def generate(self, prompt: str, system: str = "", images: list[bytes] | None = None, max_new_tokens: int = 1024,
                 json_mode: bool = False) -> str:
        if self.state != "ready":
            self.load()
        torch = self._t()
        images = (images or [])[:config.MAX_IMAGES]
        img_tokens = config.MAX_IMAGE_TOKENS
        limit_chars = config.MAX_INPUT_TOKENS * 3 - len(images) * img_tokens * 3
        prompt = self._trim(prompt, max(4000, limit_chars))
        with self._gate.hold(interactive=not _background.get()):
            for attempt in range(3):
                try:
                    inputs = self._inputs(prompt, system, images, json_mode, img_tokens)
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
                    images = images[:max(1, len(images) - 1)] if len(images) > 1 else images
                    print(f"[engine] CUDA OOM, retrying with {img_tokens} image tokens", flush=True)
            raise RuntimeError("The GPU ran out of memory. Lower DOCMIND_MAX_IMAGE_TOKENS or use fewer documents.")


engine = Engine()


if __name__ == "__main__":
    # python -m app.engine --download   fetch the weights only
    # python -m app.engine              load the model and run a short generation (smoke test)
    import sys
    if "--download" in sys.argv:
        from huggingface_hub import snapshot_download
        print(snapshot_download(config.MODEL_ID))
        if config.EMBED_MODEL != "hashing":
            print(snapshot_download(config.EMBED_MODEL))
    else:
        engine.load()
        print(engine.info())
        print(engine.generate("Reply with the single word: ready", max_new_tokens=8))
