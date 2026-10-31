"""Per-user preferences (Settings page). Stored as JSON per account; unknown keys are dropped, bad values fall back to the default."""
import json
from datetime import datetime, timedelta, timezone

from . import auth, store

DEFAULTS = {
    # workspace
    "landing": "dashboard", "doc_view": "grid", "language": "en", "theme": "light",
    "show_activity": True, "remember_selection": True, "links_new_tab": False,
    # AI & documents
    "ai_summaries": True, "followups": True, "visual_ai": True, "auto_detect": True,
    "citation_style": "inline", "answer_length": "balanced",
    # privacy & data
    "store_history": True, "save_chat": True, "previews": True, "auto_delete_days": 0,
    # appearance
    "accent": "indigo", "density": "default",
    # notifications
    "n_analysis": True, "n_extraction": True, "n_digest": True, "n_security": True, "n_product": True,
}
CHOICES = {
    "landing": {"dashboard", "documents", "search", "insights", "ask", "visuals", "extract", "compare", "verify", "timeline", "privacy"},
    "doc_view": {"grid", "list"}, "language": {"en"}, "theme": {"light", "dark"},
    "citation_style": {"inline", "footnote", "hidden"}, "answer_length": {"short", "balanced", "detailed"},
    "auto_delete_days": {0, 7, 30, 90, 365},
    "accent": {"indigo", "blue", "green", "orange", "pink", "lavender"}, "density": {"compact", "default", "comfortable"},
}


def clean(raw: dict) -> dict:
    out = {}
    if "answer_length" not in raw and raw.get("detail") in (0, 1, 2):  # the old 0-2 "response detail" slider
        raw = {**raw, "answer_length": ("short", "balanced", "detailed")[raw["detail"]]}
    for k, default in DEFAULTS.items():
        v = raw.get(k, default)
        if isinstance(default, bool):
            out[k] = v if isinstance(v, bool) else default
        elif k in CHOICES:
            out[k] = v if v in CHOICES[k] and not isinstance(v, bool) else default
        else:
            out[k] = default
    return out


def get(uid: int) -> dict:
    row = auth.get_prefs(uid)
    try:
        return clean(json.loads(row) if row else {})
    except ValueError:
        return dict(DEFAULTS)


def save(uid: int, raw: dict) -> dict:
    merged = clean({**get(uid), **(raw or {})})
    auth.save_prefs(uid, json.dumps(merged))
    purge_expired(uid, merged)
    return merged


def purge_expired(uid: int, p: dict | None = None) -> int:
    """Deletes this user's documents older than their auto-delete setting. Returns how many were removed."""
    days = (p or get(uid))["auto_delete_days"]
    if not days:
        return 0
    cutoff = datetime.now(timezone.utc) - timedelta(days=days)
    n = 0
    for m in store.list_docs(uid):
        try:
            if datetime.fromisoformat(m["created"]) < cutoff and m.get("status") != "processing":
                store.delete(m["id"])
                n += 1
        except (KeyError, ValueError):
            pass
    return n

