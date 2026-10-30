# syntax=docker/dockerfile:1.7
# DocMind — one image for the whole project: Next.js UI + FastAPI backend + Qwen3-VL inference (CUDA).
#   docker compose up --build            (see docker-compose.yml; needs the NVIDIA Container Toolkit for GPU use)

# ---------------------------------------------------------------- 1. frontend build
FROM node:22-bookworm-slim AS web
WORKDIR /web
ENV NEXT_TELEMETRY_DISABLED=1
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
# next.config.mjs bakes the proxy target into the build; inside this image the API always listens on loopback
ENV DOCMIND_BACKEND_URL=http://127.0.0.1:8000 DOCMIND_STANDALONE=1
RUN npm run build

# ---------------------------------------------------------------- 2. runtime
FROM python:3.12-slim-bookworm AS runtime
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1
# tini reaps child processes; libgl1/libglib2.0 are needed by OpenCV (pulled in by RapidOCR); libgomp1 by onnxruntime/faiss
RUN apt-get update && apt-get install -y --no-install-recommends tini libgl1 libglib2.0-0 libgomp1 curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /srv/api
COPY requirements.txt /tmp/requirements.txt
# PyPI's Linux torch wheel bundles the CUDA runtime, so no CUDA base image is needed; the host driver is injected by the NVIDIA runtime
RUN pip install -r /tmp/requirements.txt && rm /tmp/requirements.txt

# Node runtime + the standalone Next.js server (copied from the build stage; no node_modules install here)
COPY --from=web /usr/local/bin/node /usr/local/bin/node
COPY --from=web /web/.next/standalone /srv/web
COPY --from=web /web/.next/static /srv/web/.next/static
COPY --from=web /web/public /srv/web/public
COPY backend/app /srv/api/app
COPY docker/entrypoint.sh /usr/local/bin/docmind-entrypoint

RUN useradd --create-home --uid 1000 docmind && mkdir -p /data /models && chown -R docmind:docmind /data /models /srv \
    && chmod +x /usr/local/bin/docmind-entrypoint
USER docmind

ENV DOCMIND_DATA=/data HF_HOME=/models DOCMIND_TRUST_PROXY=1 \
    PORT=3000 HOSTNAME=0.0.0.0 NODE_ENV=production
VOLUME ["/data", "/models"]
EXPOSE 3000

HEALTHCHECK --interval=20s --timeout=5s --start-period=45s --retries=5 \
    CMD curl -fsS http://127.0.0.1:8000/api/health && curl -fsS -o /dev/null http://127.0.0.1:3000/login || exit 1
ENTRYPOINT ["tini", "--", "docmind-entrypoint"]
