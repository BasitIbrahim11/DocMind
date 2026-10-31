# DocMind — Multimodal Document Intelligence

Upload PDFs and scans, then ask questions with page-level citations, extract validated JSON, compare versions, search the whole library, understand charts and find personal data — all powered by **Qwen3-VL-8B-Instruct**, run either directly on your GPU (Hugging Face transformers) or through a local **Ollama**. Documents never leave your machine.

![Dashboard](docs/screenshots/dashboard.png)

**Stack** — Next.js 14 · TypeScript · Tailwind CSS · shadcn/ui · FastAPI · PyMuPDF · Qwen3-VL (transformers 4-bit NF4 or Ollama) · BGE embeddings + BM25 + FAISS · RapidOCR · SQLite

---

## Features

| | |
|---|---|
| **Ask & Reason** | Whole-document reasoning over text, tables, charts and page images, in one full-width column. Choose **Short · Balanced · Detailed** per question: the choice sets the instruction, the token budget and a word range the answer is checked against (a one-liner is rewritten once when Detailed was asked for). Every answer states its basis, confidence, calculation (safe evaluator, never model arithmetic), reasoning steps and follow-ups; every citation has an **Evidence** button — answers never open the viewer by themselves. |
| **Evidence viewer** | One full-screen viewer shared by Ask, Extract, Compare, Verify, Insights, Search and Visual Intelligence: opens on the cited page, highlights the exact words / table / chart region (several at once), with page navigation, zoom, thumbnails, an evidence list and Close — the workspace underneath is untouched. See *How evidence works* below. |
| **Insights** | Document type, an **executive summary at three lengths** (Short ≈ 2–3 sentences · Balanced · Detailed 300+ words with page references), key metrics with Evidence buttons, findings, risks, opportunities, recommendations, outline and page-by-page summaries. Summary sentences and the figures they quote link back to where they are printed. **Export as Markdown report.** |
| **Visual Intelligence** | Raster images and vector charts are detected, cropped and analysed at **Short · Balanced · Detailed** depth (type and values → trend and insights → step-by-step reading, anomalies, relevance). **Grid and List views** show the same results — switching never loses an analysis. Ask questions about a single figure; Evidence shows the figure's region on its page. |
| **Extract** | Templates for invoices, receipts, résumés, contracts, ID documents and bank statements, plus auto-detect and custom fields. Per-field confidence, arithmetic validation (subtotal + tax = total, line items), **JSON / CSV export**, and an **Evidence** button on every field and line item that is printed in the document. |
| **Compare** | Semantic page alignment + line diff, shared passages, and free-form comparison questions answered as an A/B table. Every difference, similarity, table cell and source has an Evidence button marked **A** or **B** that opens the right document at the right page. |
| **Search** *(new)* | Hybrid semantic + keyword search across the whole library, with highlighted matches that open the exact page. |
| **Privacy Scan** *(new)* | Detects emails, phones, Luhn-validated card numbers, IBANs, SSNs, IPs, dates of birth, IDs — plus names and addresses via the VLM. **Downloads a redacted PDF** with the values removed from the file. |
| **Verify Claims** *(new)* | Paste statements, get a verdict per claim (supported / partially supported / contradicted / not found) with exact quotes. Quotes are re-checked against the document text, so the model cannot "support" a claim with words that aren't there. Verdicts: **Supported · Partially supported · Contradicted · Insufficient evidence**. Supporting and contradicting passages open in the viewer; a claim the documents don't cover shows no evidence at all. |
| **Timeline** *(new)* | Dated events from one or more documents on a single chronological timeline (regex finds dates; the model titles and categorises them); each event links to its page. |
| **Command palette** *(new)* | `Ctrl/⌘+K`: jump anywhere, open a document, search or ask. |
| **Accounts** | Argon2id passwords, TOTP two-factor with recovery codes, device management, CSRF protection, rate limiting, per-user storage quota, password reset by email. |
| **Settings** | Opened from the top bar, in four categories: **General** (workspace, default answer length, citations, privacy, notifications), **Appearance**, **AI Models** (everyone sees the active model's real status; administrators also get **live GPU / VRAM / temperature, CPU and RAM readings** refreshed every 2 s from NVML and psutil — "Unavailable" where the machine can't report a value — and switch between the local Qwen3-VL and Ollama, load/unload and run a vision self-test), **Storage** (your usage against the quota and your largest documents) and **System** (administrators: backend status, OCR, retrieval, limits). |
| **Live processing** | Uploads stream to disk as a raw body (instant, rejected early if too large). Each document shows its real stage — reading pages, embedding, saving index, ready — with a progress bar, while AI enrichment (summary, figures) finishes in the background without blocking use. |

## How evidence works

Highlights are never estimated. The backend (`evidence.py`) returns boxes in PDF points, taken from where text really is:

* **Text PDFs** — the word boxes of the PDF's text layer, turned with the page's rotation so they sit where the viewer draws it (cropped pages are measured from the crop's corner). A quote is matched to the run of words that contains it (≥ 80 % of its words) and **only the words that matched are marked**, one box per printed line. Numbers and dates match across formatting (`110` = `$110.00`, `2015-03-03` = *March 3, 2015*), and a number the page prints decides which of two similar passages is meant.
* **Scans, photos and TIFFs** — the **word boxes** RapidOCR read (from the recogniser's own character positions), saved while indexing (computed once on demand for documents indexed earlier). Detection runs at 1280 px: at 960 px it skipped a line of a 130 dpi A4 scan and misread "million".
* **Tables and charts** — a table row is marked through its words; a chart the model looked at is marked as the measured chart region. A whole table is never used as a stand-in for one cell.
* **Privacy Scan** — each finding is located on every page it appears on.

Where a claim, answer sentence, extracted value, diff line or summary sentence can't be found on the page, there is **no highlight**: the citation still opens the page, and the viewer says "Exact location unavailable". Quotes the model invents are dropped; a verdict without a real quote is reported as *Insufficient evidence*. API: `sources[].boxes`, `claims[].evidence[]`, `extract.evidence{}`, `compare.pages[].added_boxes / removed_boxes / common[]`, `search.results[].boxes` — all `[x0, y0, x1, y1]` in the page's own coordinate space (`GET /api/documents/{id}/pages/{n}` returns its width and height).

Request options: `POST /api/ask {"length": "short|balanced|detailed"}` (default: your saved preference), `GET /api/documents/{id}/summary?length=…`, `POST /api/documents/{id}/visuals/{page}/{idx}/analyze {"depth": "short|balanced|detailed"}`.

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
  API --> ENG[Model facade<br/>local 4-bit NF4 engine or Ollama<br/>priority queue · one backend on the GPU]
```

```
backend/app/
  main.py                 app wiring, middleware, error handling
  routes_system.py        health, status, prefs, dashboard, admin model controls
  routes_documents.py     upload, pages, figures, overview, report, privacy
  routes_ai.py            ask, extract, compare, search
  engine.py               local Qwen3-VL inference (quantization, scheduling, OOM recovery)
  llm.py                  model facade: exactly one active backend (local engine or Ollama), switching, health, JSON helpers
  ollama.py               Ollama client: health, model list/ps, chat, unload
  gpu.py · downloader.py  NVML GPU memory · resumable model download
  parser.py · ocr.py      layout-aware parsing, tables, figures, OCR chain (OCR word boxes are kept for evidence)
  evidence.py             where text really is on a page: word boxes (text layer / OCR), quote and sentence matching
  resources.py            live GPU (NVML) / CPU / RAM readings for Settings → AI Models
  embeddings.py · retrieval.py · store.py   embeddings, BM25/FAISS/RRF, document store
  qa.py · insights.py · extract.py · compare.py · visual.py · privacy.py · report.py · verify.py · timeline.py
  auth.py · auth_routes.py · prefs.py · settings.py · deps.py
backend/tests/            pytest suite
frontend/src/app/        routes: (auth)/ login signup forgot reset · (app)/ dashboard documents search insights ask visuals extract compare verify timeline privacy account settings
frontend/src/components/ ui (shadcn) · layout · shared (hero, length control, answer card) · evidence (viewer + button) · illustrations (SVG scenes) · one folder per feature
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
- Lazy load (or `DOCMIND_PRELOAD=1`), optional idle unload (`DOCMIND_IDLE_UNLOAD_S`), live VRAM and tokens/s in **Settings → AI model**.
- **Only one backend holds the GPU.** Switching to Ollama unloads the local model first; switching back asks Ollama to release its VRAM (`keep_alive: 0`) before loading. A broken target never replaces a working backend.
- Status is real: weights on disk, GPU memory via NVML, Ollama's `/api/version`, `/api/tags`, `/api/ps`. Unavailable, unreachable, still-downloading and timed-out models are reported as such and features fall back to extractive mode instead of hanging.
- Embeddings (BGE-small) use ~0.4 GB of VRAM when more than 1.5 GB is free, else the CPU.

### Measured on an RTX 4070 (12 GB)

| | |
|---|---|
| Upload of a document | instant (streamed to disk; indexing runs in the background) |
| 23-page paper, parse + OCR + embed | 21.6 s (was 29.5 s) |
| Multi-page TIFF scan | 8.7 s (was 23.8 s) |
| Model load (4-bit NF4, weights on SSD) | 8–18 s |
| VRAM, local model loaded | 8.7 GB total incl. KV cache and the desktop; Ollama `qwen3-vl:8b` (Q4_K_M) ≈ 9.3 GB |
| Generation speed | local 4-bit: 30–40 tokens/s · Ollama: ≈ 80 tokens/s |
| Question over a document (text + page images) | 3–4 s |
| Whole-document AI overview | ≈ 20 s |
| 40-page document, fully indexed and AI-enriched | 97 s |
| 6 concurrent questions during indexing | all answered, no errors, peak 9.6 GB |

`scripts/live_check.py` produces these numbers on your own machine. The same end-to-end checks (54 with the local model, 52 with Ollama) pass inside Docker.

## Choosing the model backend

| | Local (default) | Ollama |
|---|---|---|
| Runs | Hugging Face transformers in the API process, 4-bit NF4 on a 12 GB GPU | your Ollama server (`ollama pull qwen3-vl:8b`) |
| Speed | 30–40 tokens/s | ≈ 80 tokens/s |
| Set with | `DOCMIND_BACKEND=local` | `DOCMIND_BACKEND=ollama`, `DOCMIND_OLLAMA_URL`, `DOCMIND_OLLAMA_MODEL` |

Administrators can switch at any time in **Settings → AI model**; the choice is saved. Inside Docker, `DOCMIND_OLLAMA_URL` defaults to `http://host.docker.internal:11434`. Ollama listens on 127.0.0.1 only, which containers cannot reach, so either start it with `OLLAMA_HOST=0.0.0.0` or run `docker compose --profile ollama up -d`, which adds a small relay on the Docker bridge (not the LAN).

## Quick start

### Docker (GPU)

Requires Docker and the NVIDIA Container Toolkit.

```bash
docker compose up --build      # http://localhost:3000
```

The first start downloads the model (~17 GB) into the `docmind-models` volume (or into `DOCMIND_MODELS_DIR`, e.g. `~/.cache/huggingface` in a `.env` file, to reuse weights you already have); accounts and documents live in `docmind-data`. The first account you create becomes the administrator. API docs: `http://localhost:3000/api/docs`.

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
- **Reuse weights you already downloaded** instead of fetching 17 GB into the Docker volume: put `DOCMIND_MODELS_DIR=/home/you/.cache/huggingface` in a `.env` file next to `docker-compose.yml`.

## Configuration

| Variable | Purpose |
|---|---|
| `DOCMIND_MODEL_ID` | Hugging Face id or local folder (default `Qwen/Qwen3-VL-8B-Instruct`) |
| `DOCMIND_QUANT` | `auto` · `4bit` · `8bit` · `none` |
| `DOCMIND_MAX_IMAGE_TOKENS` / `_MAX_IMAGES` / `_MAX_INPUT_TOKENS` | VRAM and latency budget per request |
| `DOCMIND_PRELOAD`, `DOCMIND_IDLE_UNLOAD_S`, `DOCMIND_DEVICE` | Load at startup · free GPU when idle · `auto`/`cuda`/`cpu` |
| `DOCMIND_LLM_DISABLE=1` | Never load a model |
| `DOCMIND_BACKEND` | `local` (transformers) · `ollama` |
| `DOCMIND_OLLAMA_URL`, `_OLLAMA_MODEL`, `_OLLAMA_KEEP_ALIVE`, `_OLLAMA_NUM_CTX` | Ollama endpoint · model (empty = first installed vision model) · how long it stays in VRAM (default `10m`) · context size |
| `DOCMIND_AUTO_DOWNLOAD` | Fetch missing model weights in the background at startup (default on) |
| `DOCMIND_LLM_TIMEOUT` | Seconds a single model call may take (default 300) |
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

**Upgrading from v1:** an Ollama endpoint stored in `settings.json` is migrated to the Ollama backend settings (the original is kept as `settings.v1.json`); other generic OpenAI-compatible endpoints are dropped and the local model is used. Accounts and documents are untouched. Documents indexed with the old hashing embeddings are re-embedded automatically on first use.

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

Captured from the running app (Docker, real Qwen3-VL model).

| | |
|---|---|
| ![Ask & Reason: answer length and Evidence buttons](docs/screenshots/ask.png) | ![Full-screen evidence viewer](docs/screenshots/viewer.png) |
| ![Compare: A and B evidence](docs/screenshots/compare.png) | ![Verify claims](docs/screenshots/verify.png) |
| ![Extract](docs/screenshots/extract.png) | ![Insights](docs/screenshots/insights.png) |
| ![Visual Intelligence](docs/screenshots/visuals.png) | ![Timeline](docs/screenshots/timeline.png) |
| ![AI Models settings](docs/screenshots/model-gpu.png) | ![Dashboard](docs/screenshots/dashboard.png) |
| ![Search](docs/screenshots/search.png) | ![Privacy scan](docs/screenshots/privacy.png) |
