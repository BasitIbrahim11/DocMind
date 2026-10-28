#!/usr/bin/env python3
"""DocMind launcher. Works on Windows / macOS / Linux, no Docker, no GPU needed.

    python run.py              # setup (first time) + start backend and frontend
    python run.py --optional   # also install OCR / FAISS / sentence-transformers
    python run.py --prod       # build and serve the optimized frontend
"""
import argparse
import hashlib
import os
import shutil
import subprocess
import sys
import venv
from pathlib import Path

ROOT = Path(__file__).resolve().parent
WIN = os.name == "nt"
VENV = ROOT / ".venv"
PY = VENV / ("Scripts/python.exe" if WIN else "bin/python")


def run(cmd, **kw):
    print("$", " ".join(map(str, cmd)))
    subprocess.check_call(cmd, **kw)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--optional", action="store_true")
    ap.add_argument("--prod", action="store_true")
    ap.add_argument("--backend-port", default="8000")
    ap.add_argument("--frontend-port", default="3000")
    a = ap.parse_args()

    if sys.version_info < (3, 10):
        sys.exit("Python 3.10+ required")
    npm = shutil.which("npm")
    if not npm:
        sys.exit("Node.js 18.17+ (with npm) is required: https://nodejs.org")

    if not PY.exists():
        print("Creating virtualenv...")
        venv.create(VENV, with_pip=True)
    stamp = VENV / ".installed"
    req_hash = hashlib.sha256((ROOT / "backend/requirements.txt").read_bytes()).hexdigest()
    if not stamp.exists() or stamp.read_text() != req_hash or a.optional:  # reinstall when requirements change
        run([str(PY), "-m", "pip", "install", "-q", "--upgrade", "pip"])
        run([str(PY), "-m", "pip", "install", "-q", "-r", str(ROOT / "backend/requirements.txt")])
        if a.optional:
            run([str(PY), "-m", "pip", "install", "-q", "-r", str(ROOT / "backend/requirements-optional.txt")])
        stamp.write_text(req_hash)

    fe = ROOT / "frontend"
    if not (fe / "node_modules").exists():
        run([npm, "install", "--no-audit", "--no-fund"], cwd=fe)

    env = {**os.environ, "DOCMIND_BACKEND_URL": f"http://127.0.0.1:{a.backend_port}"}
    # the API is only reachable through the UI proxy here, so its X-Forwarded-For is the real client address
    backend_env = {**os.environ, "DOCMIND_TRUST_PROXY": os.environ.get("DOCMIND_TRUST_PROXY", "1")}
    if a.prod:
        run([npm, "run", "build"], cwd=fe, env=env)
    procs = [
        subprocess.Popen([str(PY), "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", a.backend_port],
                         cwd=ROOT / "backend", env=backend_env),
        subprocess.Popen([npm, "run", "start" if a.prod else "dev", "--", "-p", a.frontend_port], cwd=fe, env=env),
    ]
    print(f"\nDocMind UI:  http://localhost:{a.frontend_port}\nAPI docs:    http://localhost:{a.backend_port}/docs\n")
    try:
        for p in procs:
            p.wait()
    except KeyboardInterrupt:
        pass
    finally:
        for p in procs:
            if p.poll() is None:
                p.terminate()


if __name__ == "__main__":
    main()
