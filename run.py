#!/usr/bin/env python3
"""DocMind launcher for Windows / macOS / Linux (no Docker needed).

    python run.py                # first run: create .venv, install everything, then start API + UI (dev mode)
    python run.py --prod         # build and serve the optimized frontend
    python run.py --download     # only fetch the Qwen3-VL weights (about 17 GB) and exit
    python run.py --no-model     # start without loading any model (extractive mode)

The model loads on first use; add --preload to load it at startup.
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


def ensure_python_env(torch_index: str | None) -> None:
    if not PY.exists():
        print("Creating virtualenv...")
        venv.create(VENV, with_pip=True)
    req = ROOT / "requirements.txt"
    stamp = VENV / ".installed"
    digest = hashlib.sha256(req.read_bytes()).hexdigest()
    if stamp.exists() and stamp.read_text() == digest:  # reinstall only when requirements change
        return
    run([str(PY), "-m", "pip", "install", "-q", "--upgrade", "pip"])
    if torch_index:  # e.g. https://download.pytorch.org/whl/cu128 (Windows needs this for a CUDA build)
        run([str(PY), "-m", "pip", "install", "-q", "torch", "torchvision", "--index-url", torch_index])
    run([str(PY), "-m", "pip", "install", "-q", "-r", str(req)])
    stamp.write_text(digest)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--prod", action="store_true", help="build and serve the optimized frontend")
    ap.add_argument("--download", action="store_true", help="download the model weights and exit")
    ap.add_argument("--no-model", action="store_true", help="never load a model (extractive mode)")
    ap.add_argument("--preload", action="store_true", help="load the model at startup")
    ap.add_argument("--torch-index", help="PyTorch wheel index URL, e.g. https://download.pytorch.org/whl/cu128")
    ap.add_argument("--backend-port", default="8000")
    ap.add_argument("--frontend-port", default="3000")
    a = ap.parse_args()

    if sys.version_info < (3, 10):
        sys.exit("Python 3.10+ required")
    ensure_python_env(a.torch_index)
    if a.download:
        run([str(PY), "-m", "app.engine", "--download"], cwd=ROOT / "backend")
        return

    npm = shutil.which("npm")
    if not npm:
        sys.exit("Node.js 18.17+ (with npm) is required: https://nodejs.org")
    fe = ROOT / "frontend"
    if not (fe / "node_modules").exists():
        run([npm, "ci" if (fe / "package-lock.json").exists() else "install", "--no-audit", "--no-fund"], cwd=fe)

    env = {**os.environ, "DOCMIND_BACKEND_URL": f"http://127.0.0.1:{a.backend_port}"}
    # the API is only reachable through the UI proxy here, so its X-Forwarded-For is the real client address
    backend_env = {**os.environ, "DOCMIND_TRUST_PROXY": os.environ.get("DOCMIND_TRUST_PROXY", "1")}
    if a.no_model:
        backend_env["DOCMIND_LLM_DISABLE"] = "1"
    if a.preload:
        backend_env["DOCMIND_PRELOAD"] = "1"
    if a.prod:
        run([npm, "run", "build"], cwd=fe, env=env)
    procs = [
        subprocess.Popen([str(PY), "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", a.backend_port],
                         cwd=ROOT / "backend", env=backend_env),
        subprocess.Popen([npm, "run", "start" if a.prod else "dev", "--", "-p", a.frontend_port], cwd=fe, env=env),
    ]
    print(f"\nDocMind UI:  http://localhost:{a.frontend_port}\nAPI docs:    http://localhost:{a.backend_port}/api/docs\n")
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
