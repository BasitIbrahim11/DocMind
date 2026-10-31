import os
from pathlib import Path

DATA_DIR = Path(os.getenv("DOCMIND_DATA", Path(__file__).resolve().parent.parent / "data"))
DATA_DIR.mkdir(parents=True, exist_ok=True)

# --- Inference backend: "local" (Qwen3-VL via Hugging Face transformers) or "ollama" ---
# Plain HTTP downloads are resumable and far more reliable than the Xet transfer client on many networks.
os.environ.setdefault("HF_HUB_DISABLE_XET", "1")
BACKEND = os.getenv("DOCMIND_BACKEND", "local")
LLM_DISABLE = os.getenv("DOCMIND_LLM_DISABLE", "0") == "1"  # 1 = never use a model (extractive mode only)
LLM_VISION = os.getenv("DOCMIND_LLM_VISION", "1") == "1"  # send page images to the model
LLM_TIMEOUT = int(os.getenv("DOCMIND_LLM_TIMEOUT", "300"))  # seconds a single model call may take

# local backend
MODEL_ID = os.getenv("DOCMIND_MODEL_ID", "Qwen/Qwen3-VL-8B-Instruct")  # hub id or a local folder
# auto: bf16 when >= 22 GB of VRAM is free, otherwise 4-bit NF4 (about 7 GB, fits 12 GB cards). 4bit | 8bit | none force a mode.
QUANT = os.getenv("DOCMIND_QUANT", "auto")
DEVICE = os.getenv("DOCMIND_DEVICE", "auto")  # auto | cuda | cpu
AUTO_DOWNLOAD = os.getenv("DOCMIND_AUTO_DOWNLOAD", "1") == "1"  # fetch missing weights in the background at startup
PRELOAD = os.getenv("DOCMIND_PRELOAD", "0") == "1"  # load the model at startup instead of on first use
IDLE_UNLOAD_S = int(os.getenv("DOCMIND_IDLE_UNLOAD_S", "0"))  # free the GPU after this many idle seconds (0 = keep loaded)
# Vision token budget per image (one token covers a 32x32 px patch). Lower = less VRAM and faster prefill.
MAX_IMAGE_TOKENS = int(os.getenv("DOCMIND_MAX_IMAGE_TOKENS", "1024"))
MAX_IMAGES = int(os.getenv("DOCMIND_MAX_IMAGES", "3"))  # images per request
MAX_INPUT_TOKENS = int(os.getenv("DOCMIND_MAX_INPUT_TOKENS", "14000"))  # prompts are trimmed beyond this

# ollama backend
OLLAMA_URL = os.getenv("DOCMIND_OLLAMA_URL", "http://localhost:11434").rstrip("/")
OLLAMA_MODEL = os.getenv("DOCMIND_OLLAMA_MODEL", "")  # empty = the first installed vision model
OLLAMA_KEEP_ALIVE = os.getenv("DOCMIND_OLLAMA_KEEP_ALIVE", "10m")  # how long Ollama keeps the model in VRAM after a request
OLLAMA_NUM_CTX = int(os.getenv("DOCMIND_OLLAMA_NUM_CTX", "12288"))

# --- Retrieval ---
EMBED_MODEL = os.getenv("DOCMIND_EMBED_MODEL", "BAAI/bge-small-en-v1.5")  # sentence-transformers id; "hashing" = built-in, no download
EMBED_DEVICE = os.getenv("DOCMIND_EMBED_DEVICE", "auto")  # auto: GPU when one is present (needs ~0.4 GB), else CPU | cuda | cpu
RENDER_DPI = int(os.getenv("DOCMIND_RENDER_DPI", "130"))
OCR_ENGINE = os.getenv("DOCMIND_OCR_ENGINE", "auto")  # auto: RapidOCR, then the VLM for low-confidence pages | rapidocr | vlm
MAX_UPLOAD_MB = int(os.getenv("DOCMIND_MAX_UPLOAD_MB", "100"))
STORAGE_QUOTA_MB = int(os.getenv("DOCMIND_STORAGE_QUOTA_MB", "20480"))  # per user (default 20 GB); 0 = unlimited
MIN_EVIDENCE = float(os.getenv("DOCMIND_MIN_EVIDENCE", "0.18"))
API_DOCS = os.getenv("DOCMIND_API_DOCS", "1") == "1"  # interactive API docs at /api/docs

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
