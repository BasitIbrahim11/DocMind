# DocMind — Docker Command Reference

Docker-only commands for running DocMind. Run everything from the **project root** (the folder containing `docker-compose.yml`).

| Marker | Meaning |
|---|---|
| ✅ | Verified against this project on the reference machine (Docker Compose v5, NVIDIA runtime present). |
| ⚠️ | Standard command, not run here (needs a running container, `sudo`, or would change state). |
| 🛑 | **Destructive**: deletes data, containers, images or volumes. Read the warning first. |

**Facts the commands rely on** (from `docker-compose.yml` / `Dockerfile`)

- Compose project `docmind`, service `docmind`, image `docmind:latest`, UI on `http://localhost:3000`, API docs at `/api/docs`.
- Volumes: `docmind_docmind-data` (`/data`: accounts, documents, indexes, `.secret_key`) and `docmind_docmind-models` (`/models`: ~17 GB model cache), unless `DOCMIND_MODELS_DIR` points to a host folder.
- Optional service `ollama-relay`, only started with `--profile ollama`.

---

## 1. Prerequisites

```bash
# Confirm Docker Engine and the Compose v2 plugin are installed. Every command below uses `docker compose` (with a space).
docker --version && docker compose version
```

```bash
# Confirm the NVIDIA driver sees your GPU. DocMind's local Qwen3-VL model needs it. ✅
nvidia-smi
```

```bash
# Confirm Docker has the `nvidia` runtime (the line must contain "nvidia"). If not, the NVIDIA Container Toolkit is missing. ✅
docker info | grep -i runtimes
```

```bash
# Only if "nvidia" is missing above: register the runtime with Docker and restart the Docker daemon.
# Needs sudo and briefly stops ALL running containers. ⚠️
sudo nvidia-ctk runtime configure --runtime=docker && sudo systemctl restart docker
```

---

## 2. Configuration (`.env`)

```bash
# Reuse model weights you already downloaded instead of fetching ~17 GB into a Docker volume. Docker Compose reads `.env`
# automatically; it is git-ignored and excluded from the image. Adjust the path to your Hugging Face cache.
echo "DOCMIND_MODELS_DIR=$HOME/.cache/huggingface" >> .env
```

```bash
# The container runs as uid 1000 and must be able to write to that folder. The owner column should show 1000. ✅
ls -ldn "$HOME/.cache/huggingface"
```

```bash
# Validate docker-compose.yml together with .env. Prints nothing and exits 0 when valid. ✅
# Keep `-q`: without it Compose prints resolved values, including any secrets in .env.
docker compose config -q && echo "compose file OK"
```

---

## 3. Build

```bash
# Build the single DocMind image (Next.js UI + FastAPI + Qwen3-VL runtime). The first build downloads multi-GB wheels.
docker compose build
```

```bash
# Rebuild ignoring Docker's layer cache. Use only if a stale layer is suspected; it re-installs everything.
docker compose build --no-cache
```

```bash
# Confirm the image exists and check its size. ✅
docker images docmind
```

---

## 4. Start, stop, restart

```bash
# First start: build if needed and run in the foreground with logs. Stop with Ctrl+C.
# The first run downloads the model unless DOCMIND_MODELS_DIR already holds it. Open http://localhost:3000;
# the FIRST account you create becomes the administrator.
docker compose up --build
```

```bash
# Normal way to run: start in the background.
docker compose up -d
```

```bash
# Start on a different host port (the container always listens on 3000 internally).
DOCMIND_PORT=8080 docker compose up -d
```

```bash
# Apply changed .env or docker-compose.yml values. Compose recreates the container only if its configuration changed;
# data volumes are kept. (`docker compose restart` does NOT re-read .env.)
docker compose up -d
```

```bash
# Rebuild after changing application code and replace the running container. Data is kept.
docker compose up -d --build
```

```bash
# Stop the container without removing it. Everyone is signed out on the next start.
docker compose stop
```

```bash
# Start a container that was stopped.
docker compose start
```

```bash
# Restart the running container without recreating it.
docker compose restart docmind
```

```bash
# Stop and remove the containers and network. Volumes (accounts, documents, model cache) are KEPT. Safe.
# Never add `-v` here (see section 8).
docker compose down
```

---

## 5. Ollama backend (optional, Docker side only)

The Ollama server runs on the host and must already have a vision model installed. By default it listens on `127.0.0.1`,
which the container cannot reach.

```bash
# Start DocMind plus a small relay that exposes host Ollama on the Docker bridge only (not your LAN).
# The relay binds ${DOCMIND_BRIDGE_IP:-172.17.0.1}; set DOCMIND_BRIDGE_IP in .env if your docker0 address differs. ✅ (profile exists)
docker compose --profile ollama up -d
```

```bash
# Run DocMind with Ollama as the model backend (the URL defaults to http://host.docker.internal:11434).
# You can also switch later in Settings → AI Models, which saves the choice.
DOCMIND_BACKEND=ollama docker compose up -d
```

```bash
# Check that the container can reach Ollama on the host. Expect {"version":"…"}. ⚠️
docker compose exec docmind curl -fsS http://host.docker.internal:11434/api/version
```

---

## 6. Status, health, logs

```bash
# State of the stack; the STATUS column shows health (starting → healthy). ✅
docker compose ps -a
```

```bash
# Just the health status of the docmind container: starting | healthy | unhealthy. ⚠️
docker inspect --format '{{.State.Health.Status}}' "$(docker compose ps -q docmind)"
```

```bash
# Why a container is unhealthy: the last health-check results with their output. ⚠️
docker inspect --format '{{json .State.Health}}' "$(docker compose ps -q docmind)" | jq
```

```bash
# Health endpoint through the UI proxy. Expect {"ok":true}. Works only while the app is running.
curl -fsS http://localhost:3000/api/health
```

```bash
# Health endpoint from inside the container, bypassing the UI proxy (checks the API alone). ⚠️
docker compose exec docmind curl -fsS http://127.0.0.1:8000/api/health
```

```bash
# Follow live logs (UI + API, model download and load progress, errors). Ctrl+C stops following, not the container.
docker compose logs -f docmind
```

```bash
# Last 200 lines without following: the first thing to check when something is wrong.
docker compose logs --tail=200 docmind
```

---

## 7. Debugging

```bash
# Open a shell inside the running container (user `docmind`, working dir /srv/api). Type `exit` to leave. ⚠️
docker compose exec docmind bash
```

```bash
# Show the DocMind environment variables the container received, with secrets filtered out.
# Do not remove the filter: DOCMIND_SECRET_KEY and DOCMIND_SMTP_PASSWORD would print in clear text. ⚠️
docker compose exec docmind env | grep '^DOCMIND_' | grep -v -E 'SECRET|PASSWORD'
```

```bash
# Confirm PyTorch inside the container sees the GPU. Expect True and the GPU name. ⚠️
docker compose exec docmind python -c "import torch; print(torch.cuda.is_available(), torch.cuda.get_device_name(0))"
```

```bash
# Free disk space inside the data and model mounts. ⚠️
docker compose exec docmind df -h /data /models
```

```bash
# Live CPU and memory use of the running containers (one snapshot).
docker stats --no-stream
```

```bash
# Find what is using the port if `up` fails with "port is already allocated" (3000 = DocMind, 11434 = Ollama). ✅
ss -ltn | grep -E ':(3000|11434)\b'
```

---

## 8. Data, backup, restore

`/data` holds `auth.db`, `settings.json`, the documents and **`.secret_key`**. Back up the whole volume together.

```bash
# List DocMind's Docker volumes and confirm their exact names. ✅
docker volume ls --filter name=docmind
```

```bash
# Show where a volume lives on disk and when it was created (read-only). ⚠️
docker volume inspect docmind_docmind-data
```

```bash
# BACKUP the data volume to ./docmind-data-backup.tgz. The app is stopped first so the SQLite database is not being written.
# The archive holds accounts, documents and .secret_key: keep it private. ⚠️
docker compose stop
docker run --rm -v docmind_docmind-data:/data:ro -v "$PWD":/backup alpine:3 tar czf /backup/docmind-data-backup.tgz -C /data .
docker compose start
```

```bash
# 🛑 RESTORE the archive into the data volume. This OVERWRITES files with the same name in /data.
# Back up the current volume first if it holds anything you need. ⚠️
docker compose stop
docker run --rm -v docmind_docmind-data:/data -v "$PWD":/backup alpine:3 tar xzf /backup/docmind-data-backup.tgz -C /data
docker compose start
```

---

## 9. Cleanup

### Safe

```bash
# What Docker is using on disk (images, containers, volumes, build cache). Read-only.
docker system df
```

```bash
# Delete unused build cache. Frees disk after many rebuilds; the next build is slower. No data is lost.
docker builder prune
```

```bash
# Delete dangling (untagged) images only. `docmind:latest` and all volumes are untouched.
docker image prune
```

### 🛑 Destructive

```bash
# 🛑 Remove the DocMind image. Volumes are untouched, but the next `up` must rebuild it (long, multi-GB download).
docker compose down && docker image rm docmind:latest
```

```bash
# 🛑 DELETES ALL APP DATA: removes the containers AND the named volumes. This permanently erases every account, document,
# index and setting in `docmind_docmind-data`, and also the ~17 GB model cache in `docmind_docmind-models` (a host folder set
# via DOCMIND_MODELS_DIR is not deleted). NOT recoverable without a backup (section 8).
docker compose down -v
```

```bash
# 🛑 Delete only the model cache volume (~17 GB). Accounts and documents stay; the model downloads again on the next start.
# Only valid if you do NOT use DOCMIND_MODELS_DIR.
docker compose down && docker volume rm docmind_docmind-models
```

```bash
# 🛑 Delete only the application data volume (accounts, documents, settings, .secret_key). The model cache stays.
# NOT recoverable without a backup (section 8).
docker compose down && docker volume rm docmind_docmind-data
```

> Deliberately not listed: `docker system prune -a --volumes` and `docker volume prune`. They delete everything unused on the
> machine, including other projects' volumes and DocMind's data volumes whenever the stack is stopped.
