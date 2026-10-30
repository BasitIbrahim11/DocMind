#!/bin/bash
# Runs the API (loopback only) and the Next.js server side by side. If either dies the container exits so Docker restarts it.
set -euo pipefail

(cd /srv/api && exec python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --no-server-header) &
API=$!
(cd /srv/web && exec node server.js) &
WEB=$!

trap 'kill -TERM "$API" "$WEB" 2>/dev/null || true' TERM INT
wait -n "$API" "$WEB" || true
kill -TERM "$API" "$WEB" 2>/dev/null || true
wait || true
exit 1
