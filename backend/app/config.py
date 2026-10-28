import os
from pathlib import Path

DATA_DIR = Path(os.getenv("DOCMIND_DATA", Path(__file__).resolve().parent.parent / "data"))
DATA_DIR.mkdir(parents=True, exist_ok=True)

# OpenAI-compatible endpoint (Ollama, vLLM, LM Studio, llama.cpp, OpenAI, ...).
# Empty base URL => auto-detect local Ollama; if absent, run in "no-LLM" extractive mode.
LLM_BASE_URL = os.getenv("DOCMIND_LLM_BASE_URL", "")
LLM_MODEL = os.getenv("DOCMIND_LLM_MODEL", "qwen3-vl:8b")
LLM_API_KEY = os.getenv("DOCMIND_LLM_API_KEY", "none")
LLM_VISION = os.getenv("DOCMIND_LLM_VISION", "1") == "1"
LLM_DISABLE = os.getenv("DOCMIND_LLM_DISABLE", "0") == "1"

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
