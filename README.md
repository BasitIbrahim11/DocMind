# DocMind — Multimodal Document Intelligence

Upload PDFs and scans, then ask questions with page-level citations, extract validated JSON, compare versions, search the whole library, understand charts and find personal data — all powered by a **local Qwen3-VL-8B-Instruct** vision-language model. Documents never leave your machine.

![Dashboard](docs/screenshots/dashboard.png)

**Stack** — Next.js 14 · TypeScript · Tailwind CSS · shadcn/ui · FastAPI · PyMuPDF · Qwen3-VL (Hugging Face transformers, 4-bit NF4) · BGE embeddings + BM25 + FAISS · RapidOCR · SQLite

---

## Features

| | |
|---|---|
| **Ask & Reason** | Whole-document reasoning over text, tables, charts and page images. Every answer states its basis (stated / inferred / outside knowledge / not in document), confidence, calculation (safe evaluator, never model arithmetic), reasoning steps, follow-ups and clickable citations that highlight the cited region. |
| **Insights** | Document type, executive summary, key metrics, findings, risks, opportunities, recommendations, outline and page-by-page summaries. **Export as Markdown report.** |
| **Visual Intelligence** | Raster images and vector charts are detected, cropped and analysed (type, axes, data series, trend, anomalies). Ask questions about a single figure. |
| **Extract** | Templates for invoices, receipts, résumés, contracts, ID documents and bank statements, plus auto-detect and custom fields. Per-field confidence, arithmetic validation (subtotal + tax = total, line items), **JSON / CSV export**. |
| **Compare** | Semantic page alignment + line diff, and free-form comparison questions answered as an A/B table. |
| **Search** *(new)* | Hybrid semantic + keyword search across the whole library, with highlighted matches that open the exact page. |
| **Privacy Scan** *(new)* | Detects emails, phones, Luhn-validated card numbers, IBANs, SSNs, IPs, dates of birth, IDs — plus names and addresses via the VLM. **Downloads a redacted PDF** with the values removed from the file. |
| **Verify Claims** *(new)* | Paste statements, get a verdict per claim (supported / partially supported / contradicted / not found) with exact quotes. Quotes are re-checked against the document text, so the model cannot "support" a claim with words that aren't there. |
| **Timeline** *(new)* | Dated events from one or more documents on a single chronological timeline (regex finds dates; the model titles and categorises them); each event links to its page. |
| **Command palette** *(new)* | `Ctrl/⌘+K`: jump anywhere, open a document, search or ask. |
| **Accounts** | Argon2id passwords, TOTP two-factor with recovery codes, device management, CSRF protection, rate limiting, per-user storage quota, password reset by email. |
| **Settings** | Light/dark theme, accent colour, density, citation style, answer mode, auto-delete, notifications — saved per account. Administrators also get a **Model & GPU** panel with live VRAM. |

## Architecture

```mermaid
flowchart LR
  UI[Next.js UI<br/>shadcn/ui + Tailwind] -- /api proxy --> API[FastAPI]
  API --> AUTH[(SQLite<br/>accounts, prefs, audit)]
  API --> STORE[(Document store<br/>pages · chunks · vectors)]
  API --> RAG[Hybrid retrieval<br/>BGE + BM25 → RRF · FAISS]
  API --> PARSE[PyMuPDF layout parser<br/>tables · figures · OCR]
  RAG --> ENG
  PARSE -- scanned pages --> OCR[RapidOCR → VLM]
  API --> ENG[Qwen3-VL engine<br/>4-bit NF4 · priority queue]
```

```
backend/app/
  main.py                 app wiring, middleware, error handling
  routes_system.py        health, status, prefs, dashboard, admin model controls
  routes_documents.py     upload, pages, figures, overview, report, privacy
  routes_ai.py            ask, extract, compare, search
  engine.py               local Qwen3-VL inference (quantization, scheduling, OOM recovery)
  llm.py                  model facade: local engine or any OpenAI-compatible server; JSON helpers
  parser.py · ocr.py      layout-aware parsing, tables, figures, OCR chain
  embeddings.py · retrieval.py · store.py   embeddings, BM25/FAISS/RRF, document store
  qa.py · insights.py · extract.py · compare.py · visual.py · privacy.py · report.py · verify.py · timeline.py
  auth.py · auth_routes.py · prefs.py · settings.py · deps.py
backend/tests/            pytest suite
frontend/src/app/        routes: (auth)/ login signup forgot reset · (app)/ dashboard documents search insights ask visuals extract compare verify timeline privacy account settings · viewer
frontend/src/components/ ui (shadcn) · layout · shared · one folder per feature
scripts/make_samples.py · scripts/live_check.py   sample documents · live end-to-end check against a running server
docker/entrypoint.sh · Dockerfile · docker-compose.yml · run.py
```

## GPU memory and performance

Qwen3-VL-8B in bf16 needs ~17 GB. DocMind picks the mode from the free VRAM at load time (`DOCMIND_QUANT=auto`):

| Free VRAM | Mode | Weights |
|---|---|---|
| ≥ 22 GB | bf16 | ~17 GB |
| otherwise (e.g. RTX 4070, 12 GB) | **4-bit NF4**, double quantization, bf16 compute | ~7 GB |

- The vision tower and `lm_head` stay in bf16 — quantizing them hurts OCR and chart reading.
- Images are downscaled to a **visual-token budget** (`DOCMIND_MAX_IMAGE_TOKENS`, default 1024 ≈ 1 MP) and at most 3 per request; prompts are trimmed to `DOCMIND_MAX_INPUT_TOKENS` keeping the question and output format intact.
- One generation at a time, with a **priority gate**: interactive questions overtake queued background work (indexing, figure analysis).
- JSON replies are forced by pre-filling `{`; malformed JSON is retried once.
- CUDA out-of-memory is caught, the cache cleared and the request retried with smaller images.
- Lazy load (or `DOCMIND_PRELOAD=1`), optional idle unload (`DOCMIND_IDLE_UNLOAD_S`), live VRAM and tokens/s in **Settings → Model & GPU**.
- Embeddings (BGE-small) run on the CPU so they never compete for VRAM.

### Measured on an RTX 4070 (12 GB)

| | |
|---|---|
| Model load (4-bit NF4, weights on SSD) | 8–18 s |
| VRAM, model loaded | 7.5 GiB (≈ 9–9.6 GiB total during heavy use, incl. KV cache and the desktop) |
| Generation speed | 30–40 tokens/s |
| Question over a document (text + page images) | 3–4 s |
| Whole-document AI overview | ≈ 20 s |
| 40-page document, fully indexed and AI-enriched | 97 s |
| 6 concurrent questions during indexing | all answered, no errors, peak 9.6 GB |

`scripts/live_check.py` produces these numbers on your own machine.

## Quick start

### Docker (GPU)

Requires Docker and the NVIDIA Container Toolkit.

```bash
docker compose up --build      # http://localhost:3000
```

The first start downloads the model (~17 GB) into the `docmind-models` volume; accounts and documents live in `docmind-data`. The first account you create becomes the administrator. API docs: `http://localhost:3000/api/docs`.

No GPU? Remove the `deploy` block and set `DOCMIND_LLM_DISABLE=1` (extractive mode) or `DOCMIND_DEVICE=cpu` (very slow).

### Local

Requires Python 3.10+ and Node.js 18.17+.

```bash
python run.py --download       # optional: fetch the model weights first
python run.py                  # creates .venv, installs dependencies, starts API + UI
python run.py --prod           # optimized frontend build
```

UI: http://localhost:3000 · API docs: http://localhost:8000/api/docs. On Windows install a CUDA build of PyTorch first (`python run.py --torch-index https://download.pytorch.org/whl/cu128`).

Without a GPU or model, everything still works in **extractive mode**: layout parsing, OCR, hybrid search, extractive answers with refusal on weak evidence, regex invoice extraction, privacy scanning, comparison diffs.

### Slow or unreliable network

- **Model download stalls at 0 bytes:** the Hugging Face Xet transfer client can hang on some networks. Use plain HTTP: `HF_HUB_DISABLE_XET=1 python run.py --download`. Downloads resume where they stopped.
- **Docker build is slow (multi-GB CUDA wheels):** download the wheels once on the host and hand them to the build; the default build is unchanged.
  ```bash
  pip download -r requirements.txt -d wheelhouse
  docker buildx build --build-context wheels=./wheelhouse -t docmind:latest .
  ```
- **Reuse weights you already downloaded** instead of fetching 17 GB into the Docker volume: mount your cache, e.g. add `- ~/.cache/huggingface:/models` to the service's `volumes`.

## Configuration

| Variable | Purpose |
|---|---|
| `DOCMIND_MODEL_ID` | Hugging Face id or local folder (default `Qwen/Qwen3-VL-8B-Instruct`) |
| `DOCMIND_QUANT` | `auto` · `4bit` · `8bit` · `none` |
| `DOCMIND_MAX_IMAGE_TOKENS` / `_MAX_IMAGES` / `_MAX_INPUT_TOKENS` | VRAM and latency budget per request |
| `DOCMIND_PRELOAD`, `DOCMIND_IDLE_UNLOAD_S`, `DOCMIND_DEVICE` | Load at startup · free GPU when idle · `auto`/`cuda`/`cpu` |
| `DOCMIND_LLM_DISABLE=1` | Never load a model |
| `DOCMIND_LLM_BASE_URL`, `_MODEL`, `_API_KEY` | Use a remote OpenAI-compatible server instead (vLLM, Ollama, …) |
| `DOCMIND_EMBED_MODEL` | Sentence-transformers id, or `hashing` (no download) |
| `DOCMIND_OCR_ENGINE` | `auto` (RapidOCR → VLM on low confidence) · `rapidocr` · `vlm` |
| `DOCMIND_DATA`, `HF_HOME` | Data folder · model cache |
| `DOCMIND_STORAGE_QUOTA_MB`, `DOCMIND_MAX_UPLOAD_MB` | Per-user quota (default 20 GB, `0` = unlimited) · upload limit |
| `DOCMIND_ALLOW_SIGNUP=0` | Close public signup (the first account is always allowed) |
| `DOCMIND_SMTP_HOST` `_PORT` `_USER` `_PASSWORD` `_FROM` `_STARTTLS` | Enable password-reset emails |
| `DOCMIND_PUBLIC_URL`, `DOCMIND_COOKIE_SECURE=1` | Address used in reset links · mark cookies `Secure` (**set when serving HTTPS**) |
| `DOCMIND_TRUST_PROXY=1` | Read client IP from `X-Forwarded-For` (set by `run.py` and Docker) |
| `DOCMIND_SECRET_KEY` | Fernet key for authenticator secrets (else generated into `DATA/.secret_key`) |
| `DOCMIND_API_DOCS=0` | Hide `/api/docs` |

**Upgrading from v1:** a stored Ollama endpoint in `settings.json` is removed on startup (the original is kept as `settings.v1.json`), so the local model is used. Other settings, accounts and documents are untouched. Documents indexed with the old hashing embeddings are re-embedded automatically on first use.

## Security notes

- Everything sits behind sign-in; each user only sees their own documents. State-changing requests need a CSRF token; AI endpoints are rate-limited per user; uploads are validated by magic bytes, size and quota.
- Sessions use `HttpOnly`, `SameSite=Lax` cookies; only token hashes are stored. Restarting the server signs everyone out.
- Model output is rendered as text (never raw HTML). Privacy-scan values are masked in API responses; only the redacted PDF removes them from a file.
- Back up `DATA/auth.db` together with `DATA/.secret_key`. Terminate TLS in front of the UI and set `DOCMIND_COOKIE_SECURE=1`.

## Tests

```bash
pip install -r requirements.txt && pytest            # backend: auth, API, retrieval, privacy, extraction, engine, model-path integration
cd frontend && npm install && npm run typecheck && npm test
```

`python scripts/make_samples.py && python scripts/live_check.py --require-ai` runs the **real model** end to end (OCR, indexing, Q&A, extraction, comparison, verification, timeline, charts) and prints answers, latency and VRAM; it fails if any step falls back to a non-AI path. The model-path unit tests drive every prompt → JSON → post-processing path with a fake model, so they run without GPU weights. `python -m app.engine` (from `backend/`) loads the real model and runs a smoke generation.

## Screenshots

Captured from the running app with the real Qwen3-VL model.

| | |
|---|---|
| ![Ask & Reason with citation](docs/screenshots/ask.png) | ![Citation viewer](docs/screenshots/viewer.png) |
| ![Compare](docs/screenshots/compare.png) | ![Verify claims](docs/screenshots/verify.png) |
| ![Timeline](docs/screenshots/timeline.png) | ![Extract](docs/screenshots/extract.png) |
| ![Model & GPU](docs/screenshots/model-gpu.png) | ![Dashboard](docs/screenshots/dashboard.png) |
| ![Search](docs/screenshots/search.png) | ![Privacy scan](docs/screenshots/privacy.png) |
