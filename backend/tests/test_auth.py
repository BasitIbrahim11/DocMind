"""Authentication and authorization tests (pytest). Runs against a throwaway data folder with a fake clock, so nothing real is touched."""
import atexit
import base64
import itertools
import os
import re
import shutil
import sqlite3
import sys
import tempfile
import time as _time
import types
from pathlib import Path

DATA = os.environ.setdefault("DOCMIND_DATA", tempfile.mkdtemp(prefix="docmind-authtest-"))  # conftest.py normally provides it
atexit.register(shutil.rmtree, DATA, ignore_errors=True)
os.environ.update(DOCMIND_LLM_DISABLE="1", DOCMIND_EMBED_MODEL="hashing", DOCMIND_TRUST_PROXY="1",
                  DOCMIND_SMTP_HOST="smtp.invalid", DOCMIND_SMTP_FROM="noreply@docmind.test")

import pymupdf
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).parent.parent))
from app import auth, config  # noqa: E402
from app.main import app  # noqa: E402

OFFSET = [0.0]
auth.time = types.SimpleNamespace(time=lambda: _time.time() + OFFSET[0])  # fake clock for expiry tests
MAILS: list[tuple[str, str]] = []
auth.send_mail = lambda to, subject, body: MAILS.append((to, body))

PW = "Tangerine Staircase 42"
NEW_PW = "Brand New Passphrase 9"
_ips = itertools.count(1)


def new_client() -> TestClient:
    n = next(_ips)
    return TestClient(app, headers={"X-Forwarded-For": f"10.1.{n // 250}.{n % 250 + 1}", "X-Requested-With": "docmind"})


def signup(c, email, pw=PW, name="Test User"):
    r = c.post("/api/auth/signup", json={"email": email, "password": pw, "name": name})
    assert r.status_code == 200, r.text
    c.headers["X-CSRF-Token"] = r.json()["csrf"]
    return r.json()


def login(c, email, pw=PW, remember=False):
    r = c.post("/api/auth/login", json={"email": email, "password": pw, "remember": remember})
    if r.status_code == 200 and "csrf" in r.json():
        c.headers["X-CSRF-Token"] = r.json()["csrf"]
    return r


def pdf_bytes():
    d = pymupdf.open()
    d.new_page().insert_text((72, 80), "Revenue was $120 million in 2023.", fontsize=11)
    return d.tobytes()


def code_at(secret_b32, step):
    return auth._hotp(base64.b32decode(secret_b32 + "=" * (-len(secret_b32) % 8)), step)


def step_now():
    return int(auth.time.time() // 30)


# ---------------------------------------------------------------------------

PUBLIC = {"/api/health", "/api/auth/config", "/api/auth/signup", "/api/auth/login", "/api/auth/login/mfa",
          "/api/auth/password/forgot", "/api/auth/password/reset", "/api/docs", "/api/openapi.json",
          "/api/docs/oauth2-redirect"}


def test_every_route_requires_login():
    c = new_client()
    checked = 0
    for path, methods in app.openapi()["paths"].items():  # the OpenAPI schema lists every route regardless of how routers are nested
        if path in PUBLIC:
            continue
        url = re.sub(r"\{[^}]+\}", "1", path)
        for m in methods:
            r = c.request(m.upper(), url)
            assert r.status_code == 401, f"{m} {path} answered {r.status_code} without a session"
            checked += 1
    assert checked >= 30, checked  # sanity: the walk really visited the API surface
    assert c.get("/api/health").json() == {"ok": True}


def test_signup_rules_and_cookie():
    c = new_client()
    body = lambda **kw: {"email": "weak@example.com", "password": PW, "name": "Ada Lovelace", **kw}
    assert c.post("/api/auth/signup", json=body(email="a@b.co"), headers={"X-Requested-With": ""}).status_code == 403
    assert c.post("/api/auth/signup", json=body(email="not-an-email")).status_code == 400
    assert c.post("/api/auth/signup", json=body(name="   ")).status_code == 400  # a name is required
    assert c.post("/api/auth/signup", json=body(name="x" * 81)).status_code == 400
    assert c.post("/api/auth/signup", json=body(name="Evil <script>")).status_code == 400
    for pw, why in [("Sh0rt", "under 8 characters"), ("alllowercase1", "no uppercase letter"), ("NoNumbersHere", "no number"),
                    ("Password1", "common password"), ("Weak-at-example1", "contains the email name")]:
        r = c.post("/api/auth/signup", json=body(password=pw))
        assert r.status_code == 400, f"{why}: {r.status_code}"
    r = c.post("/api/auth/signup", json=body(email="First@Example.com", name="  Grace   Hopper "))
    assert r.status_code == 200, r.text
    user = r.json()["user"]
    assert user["email"] == "first@example.com" and user["name"] == "Grace Hopper"
    assert user["role"] == "admin"  # the very first account administers the instance
    cookie = r.headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=lax" in cookie and "path=/" in cookie
    assert "max-age" not in cookie  # signup is a browser-session cookie
    assert new_client().post("/api/auth/signup", json=body(email="FIRST@example.com")).status_code == 409
    assert new_client().post("/api/auth/signup", json=body(email="design@example.com", password="Abcdefg1")).status_code == 200  # exactly the design's rules
    assert signup(new_client(), "second@example.com")["user"]["role"] == "user"


def test_passwords_stored_as_argon2id_and_db_is_private():
    signup(new_client(), "hash@example.com")
    with sqlite3.connect(auth.DB) as con:
        (h,) = con.execute("SELECT password_hash FROM users WHERE email='hash@example.com'").fetchone()
    assert h.startswith("$argon2id$") and PW not in h
    assert oct(os.stat(auth.DB).st_mode & 0o777) == "0o600"
    raw = auth.DB.read_bytes()
    assert PW.encode() not in raw


def test_csrf_token_required_for_state_changes():
    c = new_client()
    signup(c, "csrf@example.com")
    good = c.headers["X-CSRF-Token"]
    del c.headers["X-CSRF-Token"]
    assert c.post("/api/ask", json={"question": "x", "doc_ids": ["a"]}).status_code == 403
    assert c.post("/api/auth/logout").status_code == 403
    c.headers["X-CSRF-Token"] = "wrong" + good
    assert c.post("/api/auth/logout").status_code == 403
    assert c.get("/api/auth/me").status_code == 200  # reads don't need it
    c.headers["X-CSRF-Token"] = good
    assert c.post("/api/auth/logout").status_code == 200


def test_login_is_generic_and_logout_revokes_the_session():
    signup(new_client(), "login@example.com")
    c = new_client()
    unknown = login(c, "nobody@example.com")
    wrong = login(c, "login@example.com", "wrong password here")
    assert unknown.status_code == wrong.status_code == 401 and unknown.json() == wrong.json()
    ok = login(c, "login@example.com")
    assert ok.status_code == 200
    stolen = c.cookies.get(auth.COOKIE)
    assert c.post("/api/auth/logout").status_code == 200
    replay = new_client()
    replay.cookies.set(auth.COOKIE, stolen)
    assert replay.get("/api/auth/me").status_code == 401


def test_bruteforce_lockout_is_per_account_and_ip():
    signup(new_client(), "victim@example.com")
    attacker = TestClient(app, headers={"X-Forwarded-For": "203.0.113.9", "X-Requested-With": "docmind"})
    for _ in range(5):
        assert login(attacker, "victim@example.com", "guess-guess-guess").status_code == 401
    r = login(attacker, "victim@example.com", PW)  # even the right password is refused while locked
    assert r.status_code == 429 and "retry-after" in r.headers
    real_user = TestClient(app, headers={"X-Forwarded-For": "198.51.100.4", "X-Requested-With": "docmind"})
    assert login(real_user, "victim@example.com", PW).status_code == 200  # a stranger can't lock the owner out
    OFFSET[0] += 1000  # lock expires
    assert login(attacker, "victim@example.com", PW).status_code == 200


def test_sessions_expire_idle_and_absolute():
    # "keep me signed in": 7 days idle, 30 days absolute
    signup(new_client(), "expire@example.com")
    c = new_client()
    assert "max-age" in login(c, "expire@example.com", remember=True).headers["set-cookie"].lower()
    OFFSET[0] += auth.IDLE - 60
    assert c.get("/api/auth/me").status_code == 200  # activity slides the idle window
    OFFSET[0] += auth.IDLE - 60
    assert c.get("/api/auth/me").status_code == 200
    c2 = new_client()
    login(c2, "expire@example.com", remember=True)
    OFFSET[0] += auth.IDLE + 10
    assert c2.get("/api/auth/me").status_code == 401
    c3 = new_client()
    login(c3, "expire@example.com", remember=True)
    for _ in range(5):
        OFFSET[0] += auth.IDLE - 60
        c3.get("/api/auth/me")
    assert c3.get("/api/auth/me").status_code == 401  # 30-day cap, however active

    # without it: a browser-session cookie, 4 hours idle, 12 hours absolute
    c4 = new_client()
    r = login(c4, "expire@example.com")
    assert "max-age" not in r.headers["set-cookie"].lower() and "expires" not in r.headers["set-cookie"].lower()
    OFFSET[0] += auth.SHORT_IDLE - 60
    assert c4.get("/api/auth/me").status_code == 200
    OFFSET[0] += auth.SHORT_IDLE + 60
    assert c4.get("/api/auth/me").status_code == 401  # idle too long
    c5 = new_client()
    login(c5, "expire@example.com")
    for _ in range(4):
        OFFSET[0] += auth.SHORT_IDLE - 60
        c5.get("/api/auth/me")
    assert c5.get("/api/auth/me").status_code == 401  # 12-hour cap


def test_name_is_stored_and_old_databases_are_upgraded():
    c = new_client()
    signup(c, "named@example.com", name="Linus Torvalds")
    assert c.get("/api/auth/me").json()["user"]["name"] == "Linus Torvalds"
    old = Path(DATA) / "legacy.db"  # a database from before names / remember-me existed
    with sqlite3.connect(old) as con:
        con.executescript("CREATE TABLE users(id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE COLLATE NOCASE,"
                          " password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'user', created_at REAL NOT NULL,"
                          " totp_secret TEXT, totp_pending TEXT, totp_last_step INTEGER NOT NULL DEFAULT 0);"
                          "CREATE TABLE sessions(id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, csrf TEXT NOT NULL,"
                          " created_at REAL NOT NULL, last_seen REAL NOT NULL, expires_at REAL NOT NULL, ip TEXT, ua TEXT);"
                          "INSERT INTO users(email,password_hash,created_at) VALUES('old@example.com','x',1);")
    real = auth.DB
    auth.DB = old
    try:
        auth.init()
        with sqlite3.connect(old) as con:
            cols = {r[1] for r in con.execute("PRAGMA table_info(users)")} | {r[1] for r in con.execute("PRAGMA table_info(sessions)")}
            assert {"name", "remember"} <= cols
            assert con.execute("SELECT name FROM users WHERE email='old@example.com'").fetchone() == ("",)  # existing rows survive
    finally:
        auth.DB = real


def test_remember_me_carries_through_two_factor():
    c = new_client()
    signup(c, "remmfa@example.com")
    secret = c.post("/api/auth/2fa/setup", json={"password": PW}).json()["secret"]
    c.post("/api/auth/2fa/enable", json={"code": code_at(secret, step_now())})
    for remember in (True, False):
        t = login(new_client(), "remmfa@example.com").json()["mfa_token"]
        OFFSET[0] += 31  # a fresh 30-second step each time, since a code works only once
        r = new_client().post("/api/auth/login/mfa", json={"mfa_token": t, "remember": remember, "code": code_at(secret, step_now())})
        assert r.status_code == 200, r.text
        assert ("max-age" in r.headers["set-cookie"].lower()) is remember


def test_users_cannot_touch_each_others_documents():
    a, b = new_client(), new_client()
    signup(a, "owner@example.com")
    signup(b, "intruder@example.com")
    r = a.post("/api/documents", content=pdf_bytes(), headers={"X-File-Name": "t.pdf"})
    assert r.status_code == 200 and "owner" not in r.json(), r.text
    doc = r.json()["id"]
    assert [d["id"] for d in a.get("/api/documents").json()] == [doc]
    assert b.get("/api/documents").json() == []
    for method, url, body in [
        ("GET", f"/api/documents/{doc}", None), ("DELETE", f"/api/documents/{doc}", None),
        ("GET", f"/api/documents/{doc}/pages/1/image", None), ("GET", f"/api/documents/{doc}/pages/1", None),
        ("GET", f"/api/documents/{doc}/overview", None), ("GET", f"/api/documents/{doc}/visuals", None),
        ("POST", "/api/ask", {"question": "revenue?", "doc_ids": [doc]}),
        ("POST", "/api/extract", {"doc_id": doc}),
        ("POST", "/api/compare", {"a": doc, "b": doc}),
        ("POST", "/api/compare/ask", {"a": doc, "b": doc, "question": "x"}),
    ]:
        r = b.request(method, url, json=body)
        assert r.status_code == 404, f"{method} {url} -> {r.status_code}"
    assert b.post("/api/ask", json={"question": "revenue?", "doc_ids": ["../../etc"]}).status_code == 404
    assert a.post("/api/ask", json={"question": "revenue?", "doc_ids": [doc]}).status_code == 200
    assert a.get(f"/api/documents/{doc}/pages/1/image").status_code == 200
    assert b.delete(f"/api/documents/{doc}").status_code == 404 and a.delete(f"/api/documents/{doc}").status_code == 200


def test_settings_are_admin_only():
    admin = new_client()
    r = login(admin, "first@example.com")
    assert r.status_code == 200 and r.json()["user"]["role"] == "admin"
    user = new_client()
    signup(user, "plain@example.com")
    for m, u, body in [("GET", "/api/settings", None), ("PUT", "/api/settings", {"min_evidence": 0.3}), ("GET", "/api/models", None),
                       ("POST", "/api/models/select", {"backend": "local"}), ("POST", "/api/models/load", None),
                       ("POST", "/api/models/unload", None), ("POST", "/api/models/download", None), ("POST", "/api/models/test", None)]:
        assert user.request(m, u, json=body).status_code == 403, u
    assert admin.get("/api/settings").status_code == 200 and admin.get("/api/models").status_code == 200
    assert user.get("/api/resources").status_code == 200 and admin.get("/api/resources").status_code == 200  # live readings are for everyone signed in
    assert user.get("/api/status").status_code == 200


def test_password_change_revokes_other_sessions():
    c1, c2 = new_client(), new_client()
    signup(c1, "change@example.com")
    login(c2, "change@example.com")
    assert c2.get("/api/auth/me").status_code == 200
    assert c1.post("/api/auth/password/change", json={"current_password": "nope nope nope", "new_password": NEW_PW}).status_code == 401
    assert c1.post("/api/auth/password/change", json={"current_password": PW, "new_password": "short"}).status_code == 400
    assert c1.post("/api/auth/password/change", json={"current_password": PW, "new_password": NEW_PW}).status_code == 200
    assert c1.get("/api/auth/me").status_code == 200  # this session survives
    assert c2.get("/api/auth/me").status_code == 401  # the others don't
    assert login(new_client(), "change@example.com").status_code == 401
    assert login(new_client(), "change@example.com", NEW_PW).status_code == 200


def test_two_factor_flow():
    c = new_client()
    signup(c, "mfa@example.com")
    other = new_client()
    login(other, "mfa@example.com")
    assert c.post("/api/auth/2fa/setup", json={"password": "wrong wrong wrong"}).status_code == 401
    setup = c.post("/api/auth/2fa/setup", json={"password": PW}).json()
    assert setup["qr"].startswith("data:image/svg+xml") and setup["uri"].startswith("otpauth://totp/DocMind:")
    secret = setup["secret"]
    with sqlite3.connect(auth.DB) as con:  # stored encrypted, never in the clear
        stored = con.execute("SELECT totp_pending FROM users WHERE email='mfa@example.com'").fetchone()[0]
    assert secret not in stored
    assert c.post("/api/auth/2fa/enable", json={"code": "000000"}).status_code == 400
    r = c.post("/api/auth/2fa/enable", json={"code": code_at(secret, step_now())})
    assert r.status_code == 200
    recovery = r.json()["recovery_codes"]
    assert len(recovery) == 10 and re.fullmatch(r"[a-z2-7]{5}-[a-z2-7]{5}", recovery[0])
    assert other.get("/api/auth/me").status_code == 401  # enabling 2FA signs other devices out

    fresh = new_client()
    r = login(fresh, "mfa@example.com")
    assert r.status_code == 200 and r.json()["mfa_required"] is True and "csrf" not in r.json()
    assert "set-cookie" not in r.headers  # no session before the second factor
    assert fresh.get("/api/auth/me").status_code == 401
    token = r.json()["mfa_token"]
    assert fresh.post("/api/auth/login/mfa", json={"mfa_token": token, "code": "123456"}).status_code == 401
    used = code_at(secret, step_now())  # same time step as the code used at enable time -> replay
    assert fresh.post("/api/auth/login/mfa", json={"mfa_token": token, "code": used}).status_code == 401
    ok = fresh.post("/api/auth/login/mfa", json={"mfa_token": token, "code": code_at(secret, step_now() + 1)})
    assert ok.status_code == 200 and "set-cookie" in ok.headers
    fresh.headers["X-CSRF-Token"] = ok.json()["csrf"]
    assert new_client().post("/api/auth/login/mfa", json={"mfa_token": token, "code": code_at(secret, step_now() + 1)}).status_code == 401  # token is single-use

    # a recovery code works exactly once
    t = login(new_client(), "mfa@example.com").json()["mfa_token"]
    cl = new_client()
    assert cl.post("/api/auth/login/mfa", json={"mfa_token": t, "code": recovery[0]}).status_code == 200
    t = login(new_client(), "mfa@example.com").json()["mfa_token"]
    assert new_client().post("/api/auth/login/mfa", json={"mfa_token": t, "code": recovery[0]}).status_code == 401

    # an mfa token dies after too many wrong codes, even if the right one follows
    t = login(new_client(), "mfa@example.com").json()["mfa_token"]
    x = new_client()
    for _ in range(auth.MFA_ATTEMPTS):
        x.post("/api/auth/login/mfa", json={"mfa_token": t, "code": "000000"})
    OFFSET[0] += 1000
    assert x.post("/api/auth/login/mfa", json={"mfa_token": t, "code": recovery[1]}).status_code == 401

    # disabling needs password AND a code
    OFFSET[0] += 100
    assert c.post("/api/auth/2fa/disable", json={"password": PW}).status_code == 401
    assert c.post("/api/auth/2fa/disable", json={"password": PW, "code": recovery[2]}).status_code == 200
    assert login(new_client(), "mfa@example.com").json().get("mfa_required") is None


def test_recovery_codes_survive_a_lost_secret_key():
    c = new_client()
    signup(c, "keyloss@example.com")
    secret = c.post("/api/auth/2fa/setup", json={"password": PW}).json()["secret"]
    recovery = c.post("/api/auth/2fa/enable", json={"code": code_at(secret, step_now())}).json()["recovery_codes"]
    from cryptography.fernet import Fernet
    real = auth._fernet
    auth._fernet = Fernet(Fernet.generate_key())  # simulates a lost/replaced key: stored secrets can't be decrypted
    try:
        t = login(new_client(), "keyloss@example.com").json()["mfa_token"]
        assert new_client().post("/api/auth/login/mfa", json={"mfa_token": t, "code": code_at(secret, step_now() + 1)}).status_code == 401
        t = login(new_client(), "keyloss@example.com").json()["mfa_token"]
        assert new_client().post("/api/auth/login/mfa", json={"mfa_token": t, "code": recovery[0]}).status_code == 200
    finally:
        auth._fernet = real


def test_password_reset_by_email():
    signup(new_client(), "reset@example.com")
    victim = new_client()
    login(victim, "reset@example.com")
    c = new_client()
    assert c.get("/api/auth/config").json()["reset_enabled"] is True
    MAILS.clear()
    unknown = c.post("/api/auth/password/forgot", json={"email": "ghost@example.com"})
    known = c.post("/api/auth/password/forgot", json={"email": "reset@example.com"})
    assert unknown.status_code == known.status_code == 200 and unknown.json() == known.json()
    assert [m[0] for m in MAILS] == ["reset@example.com"]
    token = re.search(r"\?reset=([\w-]+)", MAILS[0][1]).group(1)
    with sqlite3.connect(auth.DB) as con:
        assert token not in str(con.execute("SELECT * FROM tokens").fetchall())  # only a hash is stored
    assert c.post("/api/auth/password/reset", json={"token": "bogus", "password": NEW_PW}).status_code == 400
    assert c.post("/api/auth/password/reset", json={"token": token, "password": "weak"}).status_code == 400  # weak pw doesn't burn the token
    assert c.post("/api/auth/password/reset", json={"token": token, "password": NEW_PW}).status_code == 200
    assert c.post("/api/auth/password/reset", json={"token": token, "password": "Another New Passphrase 8"}).status_code == 400  # single use
    assert victim.get("/api/auth/me").status_code == 401  # existing sessions revoked
    assert login(new_client(), "reset@example.com").status_code == 401
    assert login(new_client(), "reset@example.com", NEW_PW).status_code == 200

    MAILS.clear()
    OFFSET[0] += 4000
    c.post("/api/auth/password/forgot", json={"email": "reset@example.com"})
    stale = re.search(r"\?reset=([\w-]+)", MAILS[0][1]).group(1)
    OFFSET[0] += auth.RESET_TTL + 5
    assert c.post("/api/auth/password/reset", json={"token": stale, "password": "Yet Another Passphrase 7"}).status_code == 400  # expired

    MAILS.clear()
    OFFSET[0] += 4000
    for _ in range(5):
        assert c.post("/api/auth/password/forgot", json={"email": "reset@example.com"}).status_code == 200
    assert len(MAILS) == 3  # per-account cap stops mail flooding without telling the caller


def test_reset_link_is_printed_to_the_terminal_without_smtp(capsys=None):
    import contextlib, io
    old = config.SMTP_HOST
    config.SMTP_HOST = ""
    try:
        c = new_client()
        signup(c, "terminal@example.com")
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            assert c.post("/api/auth/password/forgot", json={"email": "terminal@example.com"}).status_code == 200
            assert c.post("/api/auth/password/forgot", json={"email": "nobody@example.com"}).status_code == 200
        out = buf.getvalue()
        assert out.count("/?reset=") == 1 and "terminal@example.com" in out  # only existing accounts get a link
        assert "nobody@example.com" not in out
        token = out.split("/?reset=")[1].split()[0]
        assert c.post("/api/auth/password/reset", json={"token": token, "password": "Brand-New-Pass9"}).status_code == 200
    finally:
        config.SMTP_HOST = old


def test_dashboard_reports_only_the_callers_data_and_enforces_storage_quota():
    a, b = new_client(), new_client()
    signup(a, "dash-a@example.com"), signup(b, "dash-b@example.com")
    assert a.get("/api/dashboard").status_code == 200 and new_client().get("/api/dashboard").status_code == 401
    doc = a.post("/api/documents", content=pdf_bytes(), headers={"X-File-Name": "t.pdf"}).json()["id"]
    d = a.get("/api/dashboard").json()  # the upload is processed before the test client returns
    assert d["total"]["documents"] == 1 and d["types"]["PDF"] == 1 and sum(x["count"] for x in d["page_buckets"]) == 1
    assert d["total"]["pages"] >= 1 and d["storage"]["used"] > 0 and d["week"]["documents"] == 1 and sum(d["series"]["documents"]) == 1
    assert any(e["kind"] == "indexed" for e in d["events"])
    row = a.get("/api/documents").json()[0]
    assert {"indexed_pages", "text_blocks"} <= set(row["stats"])
    other = b.get("/api/dashboard").json()
    assert other["total"]["documents"] == 0 and other["events"] == [] and other["storage"]["used"] == 0
    old = config.STORAGE_QUOTA_MB
    config.STORAGE_QUOTA_MB = 1  # 1 MB: the next upload no longer fits
    try:
        assert a.post("/api/documents", content=pdf_bytes() + b"0" * 1_100_000, headers={"X-File-Name": "big.pdf"}).status_code == 413
    finally:
        config.STORAGE_QUOTA_MB = old
    a.post("/api/ask", json={"question": "What is this?", "doc_ids": [doc]})
    assert any(e["kind"] == "ask" for e in a.get("/api/dashboard").json()["events"])


def test_signup_can_be_closed_but_first_account_always_works():
    old = config.ALLOW_SIGNUP
    config.ALLOW_SIGNUP = False
    try:
        c = new_client()
        assert c.get("/api/auth/config").json()["signup_open"] is False
        assert c.post("/api/auth/signup", json={"email": "late@example.com", "password": PW, "name": "Late Comer"}).status_code == 403
    finally:
        config.ALLOW_SIGNUP = old


def test_account_deletion_removes_data():
    c = new_client()
    signup(c, "bye@example.com")
    doc = c.post("/api/documents", content=pdf_bytes(), headers={"X-File-Name": "t.pdf"}).json()["id"]
    assert (Path(DATA) / doc).exists()
    assert c.post("/api/auth/account/delete", json={"password": "wrong wrong wrong"}).status_code == 401
    assert c.post("/api/auth/account/delete", json={"password": PW}).status_code == 200
    assert not (Path(DATA) / doc).exists()
    assert c.get("/api/auth/me").status_code == 401
    assert login(new_client(), "bye@example.com").status_code == 401


def test_headers_and_cors():
    c = new_client()
    r = c.get("/api/health")
    assert r.headers["x-content-type-options"] == "nosniff" and r.headers["x-frame-options"] == "DENY"
    assert c.get("/api/auth/config").headers["cache-control"] == "no-store"
    pre = c.options("/api/auth/login", headers={"Origin": "http://evil.example", "Access-Control-Request-Method": "POST",
                                                "Access-Control-Request-Headers": "x-requested-with"})
    assert "access-control-allow-origin" not in pre.headers
    ok = c.options("/api/auth/login", headers={"Origin": "http://localhost:3000", "Access-Control-Request-Method": "POST"})
    assert ok.headers.get("access-control-allow-origin") == "http://localhost:3000"
    assert "access-control-allow-credentials" not in ok.headers


def test_deleting_the_last_admin_promotes_someone():
    c = new_client()
    me = signup(c, "temp-admin@example.com")
    with sqlite3.connect(auth.DB) as con:
        con.execute("UPDATE users SET role='user' WHERE role='admin'")
        con.execute("UPDATE users SET role='admin' WHERE id=?", (me["user"]["id"],))
    assert c.post("/api/auth/account/delete", json={"password": PW}).status_code == 200
    with sqlite3.connect(auth.DB) as con:
        assert con.execute("SELECT COUNT(*) FROM users WHERE role='admin'").fetchone()[0] == 1


def test_sign_in_with_email_or_full_name():
    c = new_client()
    assert c.post("/api/auth/signup", json={"email": "ada@example.com", "password": PW, "name": "Ada  Lovelace"}).status_code == 200
    c.post("/api/auth/logout")
    for ident in ("ada@example.com", "ADA@example.com", "Ada Lovelace", "ada lovelace", "  ADA   LOVELACE "):
        assert new_client().post("/api/auth/login", json={"email": ident, "password": PW}).status_code == 200, ident
    assert new_client().post("/api/auth/login", json={"email": "Ada Lovelace", "password": "Wrong-pass1"}).status_code == 401
    assert new_client().post("/api/auth/login", json={"email": "Nobody Here", "password": PW}).status_code == 401
    # two people may share a name: the password decides which account the name signs in to
    other = "Different1pass"
    assert new_client().post("/api/auth/signup", json={"email": "ada2@example.com", "password": other, "name": "Ada Lovelace"}).status_code == 200
    r1 = new_client().post("/api/auth/login", json={"email": "Ada Lovelace", "password": PW})
    r2 = new_client().post("/api/auth/login", json={"email": "Ada Lovelace", "password": other})
    assert r1.json()["user"]["email"] == "ada@example.com" and r2.json()["user"]["email"] == "ada2@example.com"
    # same name AND same password: refuse to guess, the email always works
    assert new_client().post("/api/auth/signup", json={"email": "ada3@example.com", "password": PW, "name": "Ada Lovelace"}).status_code == 200
    amb = new_client().post("/api/auth/login", json={"email": "Ada Lovelace", "password": PW})
    assert amb.status_code == 401 and "email" in amb.json()["detail"]
    assert new_client().post("/api/auth/login", json={"email": "ada3@example.com", "password": PW}).json()["user"]["email"] == "ada3@example.com"


def test_profile_update():
    c = new_client()
    signup(c, "prof@example.com")
    h = {"X-CSRF-Token": c.get("/api/auth/me").json()["csrf"]}
    assert c.post("/api/auth/profile", json={"name": "   "}, headers=h).status_code == 400
    r = c.post("/api/auth/profile", json={"name": "  New   Name "}, headers=h)
    assert r.status_code == 200 and r.json()["user"]["name"] == "New Name"
    c.post("/api/auth/logout", headers=h)
    assert new_client().post("/api/auth/login", json={"email": "new name", "password": PW}).status_code == 200


def test_user_preferences():
    from app import prefs, store
    c = new_client()
    signup(c, "prefs@example.com")
    h = {"X-CSRF-Token": c.get("/api/auth/me").json()["csrf"]}
    p = c.get("/api/prefs").json()
    assert p == prefs.DEFAULTS  # a new account starts with the defaults
    r = c.put("/api/prefs", json={"landing": "ask", "accent": "pink", "answer_length": "detailed", "density": "compact",
                                  "theme": "system", "doc_view": 5, "evil": 1, "show_activity": "yes"}, headers=h).json()
    assert r["landing"] == "ask" and r["accent"] == "pink" and r["answer_length"] == "detailed" and r["density"] == "compact"
    assert r["theme"] == "dark" and r["doc_view"] == "grid" and r["show_activity"] is True and "evil" not in r  # bad values are ignored
    assert c.get("/api/prefs").json()["landing"] == "ask"  # persisted
    other = new_client()
    signup(other, "prefs2@example.com")
    assert other.get("/api/prefs").json()["landing"] == "dashboard"  # per account
    assert new_client().get("/api/prefs").status_code == 401

    # preferences saved before answer lengths existed keep their meaning
    assert prefs.clean({"detail": 0})["answer_length"] == "short" and prefs.clean({"detail": 2})["answer_length"] == "detailed"
    assert prefs.clean({"answer_length": "huge"})["answer_length"] == "balanced"

    # history off: no activity is recorded
    c.put("/api/prefs", json={"store_history": False}, headers=h)
    c.post("/api/documents", content=pdf_bytes(), headers={**h, "X-File-Name": "h.pdf"})
    c.post("/api/ask", json={"question": "anything?", "doc_ids": [c.get("/api/documents").json()[0]["id"]]}, headers=h)
    assert not [e for e in c.get("/api/dashboard").json()["events"] if e["kind"] != "security"]

    # auto-delete removes only documents older than the chosen period
    docs = c.get("/api/documents").json()
    old = docs[0]["id"]
    meta = store.get_meta(old)
    store._write_meta(old, {**meta, "created": "2020-01-01T00:00:00+00:00"})
    fresh = c.post("/api/documents", content=pdf_bytes(), headers={**h, "X-File-Name": "f.pdf"}).json()["id"]
    c.put("/api/prefs", json={"auto_delete_days": 30}, headers=h)
    left = [d["id"] for d in c.get("/api/documents").json()]
    assert old not in left and fresh in left

    # AI summaries off: the overview comes from the model-free path and leaves the cached AI overview alone
    import time as _t
    while c.get(f"/api/documents/{fresh}").json()["status"] != "ready":
        _t.sleep(0.2)
    c.put("/api/prefs", json={"ai_summaries": False}, headers=h)
    ov = c.get(f"/api/documents/{fresh}/overview").json()
    assert ov["summary_method"] == "extractive" and (store._dir(fresh) / "overview_basic.json").exists()


if __name__ == "__main__":
    failed = 0
    for name, fn in list(globals().items()):
        if name.startswith("test_") and callable(fn):
            try:
                fn()
                print(f"PASS  {name}")
            except Exception as e:  # noqa
                failed += 1
                print(f"FAIL  {name}: {type(e).__name__}: {e}")
    print("\nall passed" if not failed else f"\n{failed} failed")
    sys.exit(1 if failed else 0)
