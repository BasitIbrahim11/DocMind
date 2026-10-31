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
    "citation_style": "inline", "answer_mode": "balanced", "detail": 1,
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
    "citation_style": {"inline", "footnote", "hidden"}, "answer_mode": {"concise", "balanced", "analytical"},
    "detail": {0, 1, 2}, "auto_delete_days": {0, 7, 30, 90, 365},
    "accent": {"indigo", "blue", "green", "orange", "pink", "lavender"}, "density": {"compact", "default", "comfortable"},
}


def clean(raw: dict) -> dict:
    out = {}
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


def style_hint(p: dict) -> str:
    """Extra instruction appended to the Q&A system prompt from the user's answer preferences."""
    parts = []
    mode = {"concise": "Keep the answer brief: a few sentences, no preamble.",
            "analytical": "Give an analytical answer: reason step by step, weigh evidence and note caveats."}.get(p["answer_mode"])
    if mode:
        parts.append(mode)
    detail = {0: "Prefer short answers with only the essential facts.",
              2: "Be thorough: include supporting details, context and the relevant numbers."}.get(p["detail"])
    if detail:
        parts.append(detail)
    return " ".join(parts)
