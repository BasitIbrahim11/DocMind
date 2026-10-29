import os
from pathlib import Path

DATA_DIR = Path(os.getenv("DOCMIND_DATA", Path(__file__).resolve().parent.parent / "data"))
DATA_DIR.mkdir(parents=True, exist_ok=True)

# OpenAI-compatible endpoint (Ollama, vLLM, LM Studio, llama.cpp, OpenAI, ...).
# Empty base URL => auto-detect local Ollama; if absent, run in "no-LLM" extractive mode.
LLM_BASE_URL = os.getenv("DOCMIND_LLM_BASE_URL", "")
# The "-instruct" edition answers immediately; the plain "qwen3-vl" tag on Ollama is the *thinking* edition and is several times slower.
LLM_MODEL = os.getenv("DOCMIND_LLM_MODEL", "qwen3-vl:8b-instruct")
LLM_API_KEY = os.getenv("DOCMIND_LLM_API_KEY", "none")
LLM_VISION = os.getenv("DOCMIND_LLM_VISION", "1") == "1"
LLM_DISABLE = os.getenv("DOCMIND_LLM_DISABLE", "0") == "1"
# "Thinking" models (e.g. Qwen3-VL on Ollama) spend hidden reasoning tokens that count against max_tokens, and not every server
# lets you switch that off. This much extra headroom is added to every request so the answer itself is never starved.
LLM_THINK_TOKENS = int(os.getenv("DOCMIND_LLM_THINK_TOKENS", "3500"))
# Skip hidden reasoning on thinking models by pre-filling an empty <think></think> block (20 s -> 1 s per answer).
# auto = only for Qwen3-style thinking models; 1 = always; 0 = never (e.g. servers that reject a trailing assistant message).
LLM_NO_THINK = os.getenv("DOCMIND_LLM_NO_THINK", "auto")

EMBED_MODEL = os.getenv("DOCMIND_EMBED_MODEL", "")  # empty => built-in hashing embeddings
RENDER_DPI = int(os.getenv("DOCMIND_RENDER_DPI", "130"))
MAX_UPLOAD_MB = int(os.getenv("DOCMIND_MAX_UPLOAD_MB", "100"))
STORAGE_QUOTA_MB = int(os.getenv("DOCMIND_STORAGE_QUOTA_MB", "20480"))  # per user (default 20 GB); 0 = unlimited
MIN_EVIDENCE = float(os.getenv("DOCMIND_MIN_EVIDENCE", "0.18"))

# --- Authentication ---
ALLOW_SIGNUP = os.getenv("DOCMIND_ALLOW_SIGNUP", "1") == "1"  # the very first account is always allowed (becomes admin)
PUBLIC_URL = os.getenv("DOCMIND_PUBLIC_URL", "http://localhost:3000").rstrip("/")  # used in password-reset emails
CORS_ORIGINS = [o.strip() for o in os.getenv("DOCMIND_CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(",") if o.strip()]
TRUST_PROXY = os.getenv("DOCMIND_TRUST_PROXY", "0") == "1"  # read the client IP from X-Forwarded-For (set only behind the UI proxy)
COOKIE_SECURE = os.getenv("DOCMIND_COOKIE_SECURE", "auto")  # auto | 1 | 0 — set 1 when served over HTTPS
SECRET_KEY = os.getenv("DOCMIND_SECRET_KEY", "")  # Fernet key; generated into DATA_DIR/.secret_key when empty
SMTP_HOST = os.getenv("DOCMIND_SMTP_HOST", "")  # empty => password reset by email is disabled
SMTP_PORT = int(os.getenv("DOCMIND_SMTP_PORT", "587"))
SMTP_USER = os.getenv("DOCMIND_SMTP_USER", "")
SMTP_PASSWORD = os.getenv("DOCMIND_SMTP_PASSWORD", "")
SMTP_FROM = os.getenv("DOCMIND_SMTP_FROM", "") or SMTP_USER
SMTP_STARTTLS = os.getenv("DOCMIND_SMTP_STARTTLS", "1") == "1"
