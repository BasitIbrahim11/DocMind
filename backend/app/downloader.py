"""Model weight downloads: completeness checks, a resumable background download and real progress (bytes on disk).
Downloads never run inside a request: callers ask `status()` and show it, so users see "Downloading 27%" instead of a hang."""
import json
import threading
import time
from pathlib import Path

_lock = threading.Lock()
_jobs: dict[str, dict] = {}


def _repo_dir(model_id: str) -> Path:
    from huggingface_hub import constants
    return Path(constants.HF_HUB_CACHE) / ("models--" + model_id.replace("/", "--"))


def snapshot(model_id: str) -> Path | None:
    """The folder transformers can load from (a local directory, or the newest cached snapshot), if one exists."""
    p = Path(model_id)
    if p.is_dir():
        return p
    repo = _repo_dir(model_id)
    ref = repo / "refs" / "main"
    if not ref.exists():
        return None
    snap = repo / "snapshots" / ref.read_text().strip()
    return snap if snap.is_dir() else None


def complete(model_id: str) -> bool:
    """True when every weight shard is fully on disk (a half-downloaded file is not linked into the snapshot until it finishes)."""
    snap = snapshot(model_id)
    if not snap or not (snap / "config.json").exists():
        return False
    index = snap / "model.safetensors.index.json"
    if index.exists():
        try:
            shards = set(json.loads(index.read_text())["weight_map"].values())
        except (OSError, ValueError, KeyError):
            return False
        return all((snap / f).exists() for f in shards)
    return any(snap.glob("*.safetensors")) or any(snap.glob("*.bin"))


def _bytes_on_disk(model_id: str) -> int:
    blobs = _repo_dir(model_id) / "blobs"
    try:
        return sum(f.stat().st_size for f in blobs.iterdir() if f.is_file())
    except OSError:
        return 0


def _expected_bytes(model_id: str) -> int | None:
    try:
        from huggingface_hub import HfApi
        info = HfApi().model_info(model_id, files_metadata=True)
        return sum(s.size or 0 for s in info.siblings) or None
    except Exception:
        return None


def status(model_id: str) -> dict:
    job = _jobs.get(model_id, {})
    present = complete(model_id)
    done = _bytes_on_disk(model_id)
    total = job.get("total")
    return {"present": present, "downloading": bool(job.get("active")), "bytes": done, "total": total,
            "progress": 1.0 if present else (min(0.99, done / total) if total else None),
            "error": job.get("error"), "attempt": job.get("attempt", 0)}


def start(model_id: str) -> bool:
    """Starts (or resumes) a background download. Returns False when one is already running or nothing is left to fetch."""
    if Path(model_id).is_dir() or complete(model_id):
        return False
    with _lock:
        if _jobs.get(model_id, {}).get("active"):
            return False
        _jobs[model_id] = job = {"active": True, "attempt": 0, "error": None, "total": None}

    def run():
        from huggingface_hub import snapshot_download
        job["total"] = _expected_bytes(model_id)
        for attempt in range(1, 61):  # a flaky link makes individual attempts fail; downloads resume where they stopped
            job["attempt"] = attempt
            try:
                snapshot_download(model_id, max_workers=4)
                job.update(active=False, error=None)
                return
            except Exception as e:
                job["error"] = f"{type(e).__name__}: {e}"[:300]
                time.sleep(min(60, 5 * attempt))
        job["active"] = False

    threading.Thread(target=run, daemon=True, name=f"download-{model_id}").start()
    return True
