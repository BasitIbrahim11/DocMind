# DocMind — Multimodal Document Intelligence

Upload PDFs/scans, ask questions, get answers with page-level citations, extract validated JSON, and compare documents.

**Stack:** FastAPI + PyMuPDF (backend) · Next.js (frontend) · Qwen3-VL via any OpenAI-compatible server (optional) · RapidOCR/PaddleOCR models (optional) · FAISS (optional).

## Run (Windows / macOS / Linux — no Docker, no GPU)

Requires Python 3.10+ and Node.js 18.17+.

```
python run.py                # first run installs everything, then starts both servers
python run.py --optional     # also installs OCR (scanned pages), FAISS, sentence-transformers
python run.py --prod         # optimized frontend build
```

UI: http://localhost:3000 · API docs: http://localhost:8000/docs

Docker is optional: `docker compose up --build`. The UI is on :3000; the API is published on `127.0.0.1:8000` only.

- **Model from a container:** the backend auto-detects Ollama on the host via `host.docker.internal`. Ollama's default (`127.0.0.1:11434`) is not reachable from a container. Pick one:
  - **Linux, no Ollama changes:** `docker compose --profile host-ollama up --build` starts a tiny forwarder that republishes Ollama on the Docker bridge address only (`172.17.0.1:11435`, not your LAN). Set `DOCMIND_BRIDGE_IP` if your `docker0` address differs.
  - Make Ollama listen on an address containers can reach (`OLLAMA_HOST=0.0.0.0:11434` — this exposes it to your network, firewall accordingly), or
  - set `DOCMIND_LLM_BASE_URL` to any OpenAI-compatible endpoint.

  Without a model DocMind runs in extractive mode. The sidebar shows "Model: …" once a model is connected.
- **Neural embeddings** (large PyTorch install) are opt-in: `docker compose build --build-arg WITH_EMBEDDINGS=1`, then set `DOCMIND_EMBED_MODEL`.
- The frontend's backend URL is fixed at image build time (`DOCMIND_BACKEND_URL` build arg).
- Ollama's default context window is small; for whole-document reasoning set `OLLAMA_CONTEXT_LENGTH=16384` (or higher).
- If image builds stall on a tethered or throttled link, build with host networking: `docker build --network host -t docmind_1-backend ./backend`.

## Graceful degradation

| Capability | Full | Fallback |
|---|---|---|
| Answering | VLM reads text + page images, computes via safe calculator | Extractive answer from top passages |
| OCR | RapidOCR → Tesseract → VLM transcription | Scanned pages stay unindexed |
| Embeddings | `DOCMIND_EMBED_MODEL=BAAI/bge-small-en-v1.5` | Built-in hashing embeddings |
| Vector search | FAISS | NumPy |
| Hardware | GPU server for the VLM | CPU only |

## Enabling Qwen3-VL

Any OpenAI-compatible endpoint works. With Ollama (CPU or GPU, all OSes): `ollama pull qwen3-vl:8b-instruct` — it is auto-detected at `localhost:11434`. Prefer the **`-instruct`** tag: the plain `qwen3-vl:8b` tag is the *thinking* edition, which spends 20–60 s reasoning before every answer. (If only the thinking edition is installed DocMind still works, just slower.) For remote/other servers (vLLM, LM Studio, cloud GPU):

```
DOCMIND_LLM_BASE_URL=http://host:8000/v1
DOCMIND_LLM_MODEL=Qwen/Qwen3-VL-8B-Instruct
DOCMIND_LLM_API_KEY=...
```

Other settings: `DOCMIND_DATA`, `DOCMIND_MIN_EVIDENCE` (hallucination gate), `DOCMIND_LLM_DISABLE=1`, `DOCMIND_LLM_VISION=0`.

## Accounts and security

Everything sits behind sign-in. Create an account on the first screen; **the first account becomes the administrator** (only admins see the *AI model connection* card at the bottom of Settings, which controls the model endpoint and API key). Each user only ever sees their own documents.

**Signing in:** use your email address **or the full name** you gave at signup. Names aren't unique, so a name is matched against every account that has it and your password decides which one you get; if two accounts share both a name and a password, sign in with the email.

## Settings

*Settings* holds per-account preferences, saved to the server the moment you change them (so they follow you across devices): default landing page and document view, theme (light/dark), accent colour, card density, AI summaries, follow-up suggestions, visual intelligence, document-type detection, citation style, answer mode and detail level (these shape the instructions sent to the model), activity history, chat history, thumbnails, auto-delete of old documents, and which notifications appear. `GET/PUT /api/prefs` serves them.

- **Passwords:** full name + email + password, 8–128 characters with at least one number and one uppercase letter, checked against a short common-password list. "Keep me signed in" at sign-in makes the session persist across browser restarts. Stored as Argon2id hashes.
- **Sessions:** restarting the server signs everyone out. A random token in an `HttpOnly`, `SameSite=Lax` cookie; only its hash is stored server-side, so sessions can be revoked. They expire after 7 days idle or 30 days total. Changing the password, enabling/disabling two-factor, or resetting by email signs other devices out; **Account → Signed-in devices** lists them.
- **Two-factor (TOTP):** Account → *Set up two-factor*, scan the QR code with any authenticator app. 10 one-time recovery codes are shown once. Codes can't be replayed; authenticator secrets are encrypted at rest.
- **Password reset by email:** needs an SMTP server (below). Links are single-use, valid 30 minutes, and never reveal whether an address has an account.
- **Abuse protection:** sign-in, 2FA, reset and signup attempts are rate-limited with temporary lockouts (per account+address, per account, and per address). Every state-changing request needs a CSRF token. Recent security events are listed under Account.
- **Delete account** removes the account and all its documents.

| Variable | Purpose |
|---|---|
| `DOCMIND_STORAGE_QUOTA_MB` | Per-user storage limit shown in the dashboard sidebar and enforced on upload (default 20480 = 20 GB; `0` = unlimited) |
| `DOCMIND_ALLOW_SIGNUP=0` | Close public signup (the very first account is always allowed) |
| `DOCMIND_SMTP_HOST`, `_PORT` (587), `_USER`, `_PASSWORD`, `_FROM`, `_STARTTLS` (1) | Enable "Forgot password?" emails (port 465 uses implicit TLS) |
| `DOCMIND_PUBLIC_URL` | Address users open DocMind at; used in reset links (default `http://localhost:3000`) |
| `DOCMIND_COOKIE_SECURE=1` | Mark the session cookie `Secure` — **set this when serving over HTTPS** |
| `DOCMIND_CORS_ORIGINS` | Extra browser origins allowed to call the API directly (default: localhost:3000) |
| `DOCMIND_TRUST_PROXY=1` | Read the client address from `X-Forwarded-For`; `run.py` and Docker set it because the UI proxy is the only client |
| `DOCMIND_SECRET_KEY` | Fernet key protecting authenticator secrets (generated into `DATA/.secret_key` if unset) |

Notes for operators:

- Accounts live in `DATA/auth.db`. **Back it up together with `DATA/.secret_key`**: without the key, authenticator codes stop working (recovery codes still do).
- Terminate TLS in front of the UI (reverse proxy) and set `DOCMIND_COOKIE_SECURE=1`; passwords and cookies must not travel over plain HTTP outside localhost.
- Documents uploaded before accounts existed have no owner and are not visible to anyone.
- Without email, a forgotten password can't be reset by the user. Someone with shell access can delete that user's row in `auth.db`, after which they can sign up again (their old documents stay orphaned and invisible).

## Dashboard

The dashboard shows your own documents only: totals with this-week changes, the document library (list/grid, view, ask, delete), document-type / page-count / content charts, storage used vs. quota, and a recent-activity feed (uploads indexed, summaries, tables, figures, Q&A, extractions, comparisons). The top-bar search finds documents or sends a question to *Ask & Reason* (`Ctrl+K`); the bell lists recent activity. `GET /api/dashboard` serves these numbers.

## Features

- Whole-document reasoning: at upload DocMind builds an overview (type, summary, key metrics, outline, page summaries). Questions are answered over that overview plus full/relevant pages, tables, chart analyses and page images, so it can infer, combine and calculate, not just quote. Each answer states its basis (stated / inferred / outside knowledge / not in document), shows reasoning steps, confidence, citations and follow-up questions.
- Visual intelligence: raster images and vector charts are detected, cropped and analysed (type, axes, data series, trends, insights); chart data is indexed for search; ask questions about any single figure.
- Comparison Q&A: ask free-form questions across two documents and get an A/B comparison table, alongside the page-by-page diff.
- Layout-aware parsing: headings, paragraphs, tables (as Markdown), figures + captions, scanned-page OCR.
- Hybrid retrieval (embeddings + keyword overlap), multi-document.
- Citations with page image viewer and bounding-box highlight.
- Hallucination control: refuses when evidence is weak; verifies answer terms/numbers against evidence.
- Structured extraction: invoice schema (Pydantic-validated, arithmetic checks) or custom fields.
- Document comparison: page alignment + line diff + optional LLM summary.

## Layout

```
backend/app/   parser, ocr, embeddings, store, qa, extract, compare, llm, main, auth, auth_routes
frontend/app/  Next.js UI
run.py         cross-platform launcher
```

Tests (use the project venv; Windows: `.venv\Scripts\python`):

```
.venv/bin/python backend/test_auth.py     # authentication + authorization (isolated, uses a temp folder)
.venv/bin/python backend/smoke_test.py    # end-to-end pipeline
```

Update project documentation