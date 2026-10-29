"""Accounts and sessions: Argon2id passwords, server-side sessions, TOTP two-factor, email password reset
and rate limiting. State lives in SQLite (DATA_DIR/auth.db); TOTP secrets are encrypted at rest."""
import base64
import hashlib
import hmac
import os
import re
import secrets
import smtplib
import sqlite3
import ssl
import struct
import time
from contextlib import contextmanager
from email.message import EmailMessage
from urllib.parse import quote

import segno
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from cryptography.fernet import Fernet, InvalidToken

from . import config

DB = config.DATA_DIR / "auth.db"
COOKIE = "docmind_session"
IDLE = 7 * 86400  # a remembered session unused this long expires
ABSOLUTE = 30 * 86400  # ...and no remembered session outlives this, however active
SHORT_IDLE = 4 * 3600  # without "keep me signed in" the session is a browser-session cookie with tighter limits
SHORT_ABSOLUTE = 12 * 3600
RESET_TTL = 1800
MFA_TTL = 300
MAX_SESSIONS = 20
MFA_ATTEMPTS = 5

_ph = PasswordHasher()
_dummy: str | None = None
_fernet: Fernet | None = None

SCHEMA = """
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user',
  created_at REAL NOT NULL,
  totp_secret TEXT,
  totp_pending TEXT,
  totp_last_step INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS sessions(
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf TEXT NOT NULL,
  remember INTEGER NOT NULL DEFAULT 1,
  created_at REAL NOT NULL, last_seen REAL NOT NULL, expires_at REAL NOT NULL,
  ip TEXT, ua TEXT);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
CREATE TABLE IF NOT EXISTS tokens(
  hash TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at REAL NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS recovery_codes(
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  hash TEXT NOT NULL,
  PRIMARY KEY(user_id, hash));
CREATE TABLE IF NOT EXISTS throttle(
  key TEXT PRIMARY KEY, count INTEGER NOT NULL, window_start REAL NOT NULL, locked_until REAL NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS audit(
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, event TEXT NOT NULL, ip TEXT, ts REAL NOT NULL);
CREATE INDEX IF NOT EXISTS audit_user ON audit(user_id, ts);
CREATE TABLE IF NOT EXISTS prefs(
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS events(
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL, title TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', ts REAL NOT NULL);
CREATE INDEX IF NOT EXISTS events_user ON events(user_id, id);
"""


@contextmanager
def _db():
    con = sqlite3.connect(DB, timeout=10)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA foreign_keys=ON")
    try:
        yield con
        con.commit()
    except BaseException:
        con.rollback()
        raise
    finally:
        con.close()


def init() -> None:
    DB.touch(mode=0o600, exist_ok=True)
    with _db() as c:
        c.execute("PRAGMA journal_mode=WAL")
        c.executescript(SCHEMA)
        # databases created before these columns existed are upgraded in place
        for table, column, ddl in (("users", "name", "name TEXT NOT NULL DEFAULT ''"),
                                   ("sessions", "remember", "remember INTEGER NOT NULL DEFAULT 1")):
            if column not in {r["name"] for r in c.execute(f"PRAGMA table_info({table})")}:
                c.execute(f"ALTER TABLE {table} ADD COLUMN {ddl}")
    for suffix in ("", "-wal", "-shm"):  # the database holds password hashes: owner-only
        p = DB.with_name(DB.name + suffix)
        if p.exists():
            os.chmod(p, 0o600)
    purge()


def end_all_sessions() -> None:
    """Signs everyone out. Called once at server start so every restart returns to the sign-in page."""
    with _db() as c:
        c.execute("DELETE FROM sessions")


def purge() -> None:
    now = time.time()
    with _db() as c:
        c.execute("DELETE FROM sessions WHERE expires_at<? OR last_seen<?", (now, now - IDLE))
        c.execute("DELETE FROM tokens WHERE expires_at<?", (now,))
        c.execute("DELETE FROM throttle WHERE locked_until<? AND window_start<?", (now, now - 7200))
        c.execute("DELETE FROM audit WHERE ts<?", (now - 90 * 86400,))
        c.execute("DELETE FROM events WHERE ts<?", (now - 90 * 86400,))


def _h(s: str) -> str:
    return hashlib.sha256(s.encode()).hexdigest()


# ---------------------------------------------------------------- passwords

COMMON = set("""password password1 password123 passw0rd passw0rd1 p@ssw0rd p@ssword1 qwerty123 qwertyuiop qwerty123456 12345678
123456789 1234567890 12345678a abc12345 abcd1234 iloveyou1 iloveyou12 letmein1 letmein123 welcome1 welcome123 admin123
admin12345 administrator changeme1 changeme123 football1 football123 baseball1 monkey123 monkey1234 dragon123 master123
sunshine1 sunshine123 princess1 princess123 trustno1 superman1 1q2w3e4r 1q2w3e4r5t 1qaz2wsx 1qaz2wsx3edc docmind1
docmind123 123123123 987654321 0123456789
""".split())
EMAIL = re.compile(r"^[^@\s]{1,64}@[^@\s]{1,252}\.[^@\s]{2,63}$")


def norm_email(email: str) -> str | None:
    e = (email or "").strip().lower()
    return e if len(e) <= 254 and EMAIL.match(e) else None


def norm_name(name: str) -> str | None:
    n = re.sub(r"\s+", " ", (name or "").strip())
    return n if 1 <= len(n) <= 80 and not re.search(r"[\x00-\x1f\x7f<>]", n) else None


def check_password(pw: str, email: str = "") -> str | None:
    """Returns a human-readable problem, or None when the password is acceptable."""
    if len(pw) < 8:
        return "Password must be at least 8 characters."
    if len(pw) > 128:
        return "Password must be at most 128 characters."
    if not re.search(r"\d", pw):
        return "Password must include at least one number."
    if not re.search(r"[A-Z]", pw):
        return "Password must include at least one uppercase letter."
    low = pw.lower()
    if low in COMMON or len(set(low)) < 5:
        return "That password is too easy to guess."
    local = email.split("@")[0].lower()
    if len(local) >= 4 and local in low:
        return "Password must not contain your email name."
    return None


def hash_password(pw: str) -> str:
    return _ph.hash(pw)


def verify_password(stored: str | None, pw: str) -> bool:
    """Always spends the same work, even for unknown accounts, so timing doesn't reveal which emails exist."""
    global _dummy
    if stored is None:
        _dummy = _dummy or _ph.hash("docmind-timing-equaliser")
        stored = _dummy
        valid_account = False
    else:
        valid_account = True
    try:
        ok = _ph.verify(stored, pw[:128])
    except (VerificationError, InvalidHashError):
        return False
    return ok and valid_account


def needs_rehash(stored: str) -> bool:
    return _ph.check_needs_rehash(stored)


# -------------------------------------------------------------------- users

def _public(r: sqlite3.Row) -> dict:
    return {"id": r["id"], "email": r["email"], "name": r["name"], "role": r["role"], "created_at": r["created_at"],
            "totp_enabled": bool(r["totp_secret"])}


def user_by_email(email: str) -> sqlite3.Row | None:
    with _db() as c:
        return c.execute("SELECT * FROM users WHERE email=?", (email,)).fetchone()


def users_by_login(identifier: str) -> list[sqlite3.Row]:
    """Accounts matching an email address or a full name. Names aren't unique, so a name can match several."""
    ident = (identifier or "").strip()
    if "@" in ident:
        e = norm_email(ident)
        r = user_by_email(e) if e else None
        return [r] if r else []
    n = norm_name(ident)
    if not n:
        return []
    with _db() as c:
        return c.execute("SELECT * FROM users WHERE name=? COLLATE NOCASE ORDER BY id LIMIT 5", (n,)).fetchall()


def set_name(uid: int, name: str) -> None:
    with _db() as c:
        c.execute("UPDATE users SET name=? WHERE id=?", (name, uid))


def user_by_id(uid: int) -> sqlite3.Row | None:
    with _db() as c:
        return c.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()


def public_user(uid: int) -> dict | None:
    r = user_by_id(uid)
    return _public(r) if r else None


def user_count() -> int:
    with _db() as c:
        return c.execute("SELECT COUNT(*) FROM users").fetchone()[0]


def signup_open() -> bool:
    return config.ALLOW_SIGNUP or user_count() == 0


def create_user(email: str, password: str, name: str = "") -> dict:
    """Raises ValueError('exists') for a duplicate email and PermissionError when signup is closed."""
    ph = hash_password(password)
    with _db() as c:
        c.execute("BEGIN IMMEDIATE")  # makes "first account becomes admin" race-free
        first = c.execute("SELECT COUNT(*) FROM users").fetchone()[0] == 0
        if not first and not config.ALLOW_SIGNUP:
            raise PermissionError("Signup is closed")
        try:
            cur = c.execute("INSERT INTO users(email,name,password_hash,role,created_at) VALUES(?,?,?,?,?)",
                            (email, name, ph, "admin" if first else "user", time.time()))
        except sqlite3.IntegrityError:
            raise ValueError("exists")
        uid = cur.lastrowid
    return public_user(uid)


def set_password(uid: int, password: str) -> None:
    with _db() as c:
        c.execute("UPDATE users SET password_hash=? WHERE id=?", (hash_password(password), uid))


def delete_user(uid: int) -> None:
    with _db() as c:
        c.execute("DELETE FROM users WHERE id=?", (uid,))
        c.execute("DELETE FROM audit WHERE user_id=?", (uid,))
        # never leave the instance without an admin (settings stay manageable)
        c.execute("UPDATE users SET role='admin' WHERE id=(SELECT MIN(id) FROM users) "
                  "AND NOT EXISTS (SELECT 1 FROM users WHERE role='admin')")


# ----------------------------------------------------------------- sessions

def new_session(uid: int, ip: str, ua: str, remember: bool = True) -> tuple[str, str]:
    token, csrf, now = secrets.token_urlsafe(32), secrets.token_urlsafe(32), time.time()
    with _db() as c:
        c.execute("INSERT INTO sessions(id,user_id,csrf,remember,created_at,last_seen,expires_at,ip,ua) VALUES(?,?,?,?,?,?,?,?,?)",
                  (_h(token), uid, csrf, int(remember), now, now, now + (ABSOLUTE if remember else SHORT_ABSOLUTE), ip, (ua or "")[:200]))
        c.execute("DELETE FROM sessions WHERE user_id=? AND id NOT IN "
                  "(SELECT id FROM sessions WHERE user_id=? ORDER BY last_seen DESC LIMIT ?)", (uid, uid, MAX_SESSIONS))
    return token, csrf


def get_session(token: str | None) -> dict | None:
    if not token:
        return None
    sid, now = _h(token), time.time()
    with _db() as c:
        r = c.execute("SELECT s.csrf, s.remember, s.last_seen, s.expires_at, u.* FROM sessions s JOIN users u ON u.id=s.user_id "
                      "WHERE s.id=?", (sid,)).fetchone()
        if not r:
            return None
        if now > r["expires_at"] or now - r["last_seen"] > (IDLE if r["remember"] else SHORT_IDLE):
            c.execute("DELETE FROM sessions WHERE id=?", (sid,))
            return None
        if now - r["last_seen"] > 300:  # sliding idle timeout, written at most every 5 minutes
            c.execute("UPDATE sessions SET last_seen=? WHERE id=?", (now, sid))
    return {"sid": sid, "csrf": r["csrf"], "user": _public(r)}


def revoke_session(sid: str, uid: int) -> None:
    with _db() as c:
        c.execute("DELETE FROM sessions WHERE id=? AND user_id=?", (sid, uid))


def revoke_user_sessions(uid: int, keep: str | None = None) -> None:
    with _db() as c:
        c.execute("DELETE FROM sessions WHERE user_id=? AND id IS NOT ?", (uid, keep))


def list_sessions(uid: int) -> list[dict]:
    with _db() as c:
        rows = c.execute("SELECT id,created_at,last_seen,ip,ua FROM sessions WHERE user_id=? ORDER BY last_seen DESC", (uid,)).fetchall()
    return [dict(r) for r in rows]


# ----------------------------------------------------- throttling and audit

def locked_for(*keys: str) -> int:
    """Seconds until the longest-running lock on any key expires (0 = not locked)."""
    now = time.time()
    with _db() as c:
        rows = [c.execute("SELECT locked_until FROM throttle WHERE key=?", (k,)).fetchone() for k in keys]
    return max([int(r["locked_until"] - now) + 1 for r in rows if r and r["locked_until"] > now] or [0])


def hit(key: str, limit: int, window: int, lock: int) -> None:
    """Counts one event; after `limit` events within `window` seconds the key is locked for `lock` seconds."""
    now = time.time()
    with _db() as c:
        c.execute("BEGIN IMMEDIATE")
        r = c.execute("SELECT count, window_start FROM throttle WHERE key=?", (key,)).fetchone()
        count, start = (1, now) if not r or now - r["window_start"] > window else (r["count"] + 1, r["window_start"])
        locked = now + lock if count >= limit else 0
        c.execute("INSERT INTO throttle(key,count,window_start,locked_until) VALUES(?,?,?,?) ON CONFLICT(key) DO UPDATE SET "
                  "count=excluded.count, window_start=excluded.window_start, locked_until=excluded.locked_until",
                  (key, 0 if locked else count, start, locked))


def clear(key: str) -> None:
    with _db() as c:
        c.execute("DELETE FROM throttle WHERE key=?", (key,))


def audit(uid: int | None, event: str, ip: str = "") -> None:
    with _db() as c:
        c.execute("INSERT INTO audit(user_id,event,ip,ts) VALUES(?,?,?,?)", (uid, event, ip, time.time()))


def activity(uid: int, limit: int = 20) -> list[dict]:
    with _db() as c:
        rows = c.execute("SELECT event,ip,ts FROM audit WHERE user_id=? ORDER BY id DESC LIMIT ?", (uid, limit)).fetchall()
    return [dict(r) for r in rows]


# ------------------------------------------------------- encryption at rest

def _crypto() -> Fernet:
    global _fernet
    if _fernet is None:
        key = config.SECRET_KEY
        if not key:
            p = config.DATA_DIR / ".secret_key"
            if not p.exists():
                try:
                    fd = os.open(p, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
                    with os.fdopen(fd, "w") as f:
                        f.write(Fernet.generate_key().decode())
                except FileExistsError:
                    pass
            key = p.read_text().strip()
        _fernet = Fernet(key.encode())
    return _fernet


def _dec(token: str | None) -> str | None:
    try:
        return _crypto().decrypt(token.encode()).decode() if token else None
    except InvalidToken:
        return None


# ------------------------------------------------------------- TOTP (RFC 6238)

def _hotp(secret: bytes, counter: int) -> str:
    mac = hmac.new(secret, struct.pack(">Q", counter), "sha1").digest()
    o = mac[-1] & 15
    return f"{(struct.unpack('>I', mac[o:o + 4])[0] & 0x7FFFFFFF) % 10**6:06d}"


def _totp_step(secret_b32: str, code: str, last_step: int) -> int | None:
    """Matching time step within ±1 window; steps already used are rejected so a code works once."""
    code = re.sub(r"\s", "", code)
    if not re.fullmatch(r"\d{6}", code):
        return None
    key = base64.b32decode(secret_b32 + "=" * (-len(secret_b32) % 8))
    now, found = int(time.time() // 30), None
    for step in (now - 1, now, now + 1):
        if hmac.compare_digest(_hotp(key, step), code) and step > last_step:
            found = step
    return found


def totp_begin(uid: int, email: str) -> dict:
    secret = base64.b32encode(os.urandom(20)).decode().rstrip("=")
    with _db() as c:
        c.execute("UPDATE users SET totp_pending=? WHERE id=?", (_crypto().encrypt(secret.encode()).decode(), uid))
    uri = f"otpauth://totp/DocMind:{quote(email)}?secret={secret}&issuer=DocMind&algorithm=SHA1&digits=6&period=30"
    return {"secret": secret, "uri": uri, "qr": segno.make(uri, error="m").svg_data_uri(scale=5, border=2)}


def totp_confirm(uid: int, code: str) -> list[str] | None:
    """Activates 2FA when `code` matches the pending secret; returns one-time recovery codes."""
    u = user_by_id(uid)
    secret = _dec(u["totp_pending"]) if u else None
    step = _totp_step(secret, code, 0) if secret else None
    if not step:
        return None
    with _db() as c:
        c.execute("UPDATE users SET totp_secret=totp_pending, totp_pending=NULL, totp_last_step=? WHERE id=?", (step, uid))
    return new_recovery_codes(uid)


def totp_disable(uid: int) -> None:
    with _db() as c:
        c.execute("UPDATE users SET totp_secret=NULL, totp_pending=NULL, totp_last_step=0 WHERE id=?", (uid,))
        c.execute("DELETE FROM recovery_codes WHERE user_id=?", (uid,))


def new_recovery_codes(uid: int, n: int = 10) -> list[str]:
    codes = []
    for _ in range(n):
        raw = base64.b32encode(os.urandom(7)).decode().lower()[:10]
        codes.append(f"{raw[:5]}-{raw[5:]}")
    with _db() as c:
        c.execute("DELETE FROM recovery_codes WHERE user_id=?", (uid,))
        c.executemany("INSERT INTO recovery_codes(user_id,hash) VALUES(?,?)", [(uid, _h(x.replace("-", ""))) for x in codes])
    return codes


def verify_second_factor(uid: int, code: str) -> bool:
    """Accepts a current authenticator code (single use) or an unused recovery code."""
    code = (code or "").strip()
    u = user_by_id(uid)
    if not u or not u["totp_secret"]:
        return False
    if re.fullmatch(r"[\d\s]{6,7}", code):
        secret = _dec(u["totp_secret"])  # undecryptable (e.g. lost key): only recovery codes can work
        step = _totp_step(secret, code, u["totp_last_step"]) if secret else None
        if not step:
            return False
        with _db() as c:  # atomic replay guard
            return c.execute("UPDATE users SET totp_last_step=? WHERE id=? AND totp_last_step<?", (step, uid, step)).rowcount == 1
    norm = re.sub(r"[\s-]", "", code).lower()
    with _db() as c:
        return c.execute("DELETE FROM recovery_codes WHERE user_id=? AND hash=?", (uid, _h(norm))).rowcount == 1


def recovery_remaining(uid: int) -> int:
    with _db() as c:
        return c.execute("SELECT COUNT(*) FROM recovery_codes WHERE user_id=?", (uid,)).fetchone()[0]


# ---------------------------------------- one-time tokens: 2FA step and reset

def _issue(kind: str, uid: int, ttl: int, single: bool) -> str:
    token = secrets.token_urlsafe(32)
    with _db() as c:
        if single:
            c.execute("DELETE FROM tokens WHERE user_id=? AND kind=?", (uid, kind))
        c.execute("INSERT INTO tokens(hash,kind,user_id,expires_at) VALUES(?,?,?,?)", (_h(token), kind, uid, time.time() + ttl))
    return token


def mfa_begin(uid: int) -> str:
    return _issue("mfa", uid, MFA_TTL, single=False)


def mfa_user(token: str) -> int | None:
    with _db() as c:
        r = c.execute("SELECT user_id FROM tokens WHERE hash=? AND kind='mfa' AND expires_at>?", (_h(token or ""), time.time())).fetchone()
    return r["user_id"] if r else None


def mfa_complete(token: str, code: str) -> int | None:
    """Verifies the second factor for a pending login. The token dies after too many wrong codes."""
    th = _h(token or "")
    with _db() as c:
        r = c.execute("SELECT user_id, expires_at, attempts FROM tokens WHERE hash=? AND kind='mfa'", (th,)).fetchone()
        if not r or r["expires_at"] < time.time():
            return None
        if r["attempts"] >= MFA_ATTEMPTS:
            c.execute("DELETE FROM tokens WHERE hash=?", (th,))
            return None
        c.execute("UPDATE tokens SET attempts=attempts+1 WHERE hash=?", (th,))
    if not verify_second_factor(r["user_id"], code):
        return None
    with _db() as c:
        c.execute("DELETE FROM tokens WHERE hash=?", (th,))
    return r["user_id"]


def reset_begin(email: str) -> tuple[str, str] | None:
    u = user_by_email(email)
    return (u["email"], _issue("reset", u["id"], RESET_TTL, single=True)) if u else None


def reset_peek(token: str) -> sqlite3.Row | None:
    with _db() as c:
        r = c.execute("SELECT u.* FROM tokens t JOIN users u ON u.id=t.user_id WHERE t.hash=? AND t.kind='reset' "
                      "AND t.expires_at>?", (_h(token or ""), time.time())).fetchone()
    return r


def reset_consume(token: str, new_password: str) -> int | None:
    u = reset_peek(token)
    if not u:
        return None
    ph = hash_password(new_password)
    with _db() as c:
        if c.execute("DELETE FROM tokens WHERE hash=? AND kind='reset'", (_h(token),)).rowcount != 1:
            return None  # already used by a concurrent request
        c.execute("UPDATE users SET password_hash=? WHERE id=?", (ph, u["id"]))
        c.execute("DELETE FROM sessions WHERE user_id=?", (u["id"],))
    return u["id"]


# --------------------------------------------------------------------- mail

def mail_enabled() -> bool:
    return bool(config.SMTP_HOST and config.SMTP_FROM)


def send_mail(to: str, subject: str, body: str) -> None:
    msg = EmailMessage()
    msg["From"], msg["To"], msg["Subject"] = config.SMTP_FROM, to, subject
    msg.set_content(body)
    try:
        ctx = ssl.create_default_context()
        smtp = smtplib.SMTP_SSL(config.SMTP_HOST, config.SMTP_PORT, timeout=15, context=ctx) if config.SMTP_PORT == 465 \
            else smtplib.SMTP(config.SMTP_HOST, config.SMTP_PORT, timeout=15)
        with smtp:
            if config.SMTP_PORT != 465 and config.SMTP_STARTTLS:
                smtp.starttls(context=ctx)
            if config.SMTP_USER:
                smtp.login(config.SMTP_USER, config.SMTP_PASSWORD)
            smtp.send_message(msg)
    except Exception as e:  # never log the message: it contains the reset link
        print(f"[auth] sending mail failed: {type(e).__name__}", flush=True)


# ------------------------------------------------------- workspace activity

def get_prefs(uid: int) -> str | None:
    with _db() as c:
        r = c.execute("SELECT data FROM prefs WHERE user_id=?", (uid,)).fetchone()
    return r["data"] if r else None


def save_prefs(uid: int, data: str) -> None:
    with _db() as c:
        c.execute("INSERT INTO prefs(user_id,data) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET data=excluded.data", (uid, data))


def security_events(uid: int, limit: int = 5) -> list[dict]:
    """Recent security-relevant audit entries, shaped like activity events for the notification bell."""
    titles = {"login_failed": "Failed sign-in attempt", "mfa_failed": "Wrong two-factor code", "password_changed": "Password changed",
              "password_reset": "Password reset by email", "2fa_enabled": "Two-factor turned on", "2fa_disabled": "Two-factor turned off"}
    with _db() as c:
        rows = c.execute(f"SELECT id,event,ip,ts FROM audit WHERE user_id=? AND event IN ({','.join('?' * len(titles))}) "
                         "ORDER BY id DESC LIMIT ?", (uid, *titles, limit)).fetchall()
    return [{"id": f"sec{r['id']}", "kind": "security", "title": titles[r["event"]], "detail": r["ip"] or "", "ts": r["ts"]} for r in rows]


def log_event(uid: int | None, kind: str, title: str, detail: str = "") -> None:
    """Records something the user did or that finished for them (shown on the dashboard's activity feed)."""
    if uid is None:
        return
    try:
        from . import prefs
        if not prefs.get(uid)["store_history"]:  # the user turned activity history off
            return
        with _db() as c:
            c.execute("INSERT INTO events(user_id,kind,title,detail,ts) VALUES(?,?,?,?,?)",
                      (uid, kind, title[:200], detail[:300], time.time()))
    except sqlite3.Error:  # activity is best effort; it must never break the action that caused it
        pass


def recent_events(uid: int, limit: int = 15) -> list[dict]:
    with _db() as c:
        rows = c.execute("SELECT id,kind,title,detail,ts FROM events WHERE user_id=? ORDER BY id DESC LIMIT ?", (uid, limit)).fetchall()
    return [dict(r) for r in rows]
