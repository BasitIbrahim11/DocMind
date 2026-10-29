"""HTTP layer for authentication (/api/auth/*) and the dependencies that protect every other route."""
import hmac

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field

from . import auth, config, store

router = APIRouter(prefix="/api/auth")
SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}


# ------------------------------------------------------------ dependencies

def client_ip(request: Request) -> str:
    if config.TRUST_PROXY:  # the UI proxy appends the peer it saw as the last entry
        fwd = request.headers.get("x-forwarded-for", "")
        if fwd:
            return fwd.split(",")[-1].strip()[:64]
    return request.client.host if request.client else "unknown"


def _secure_cookie(request: Request) -> bool:
    if config.COOKIE_SECURE in ("0", "1"):
        return config.COOKIE_SECURE == "1"
    proto = request.headers.get("x-forwarded-proto", "") if config.TRUST_PROXY else ""
    return request.url.scheme == "https" or "https" in proto.lower()


def session(request: Request) -> dict:
    """Authenticated session. State-changing requests must also echo the session's CSRF token."""
    s = auth.get_session(request.cookies.get(auth.COOKIE))
    if not s:
        raise HTTPException(401, "Not signed in")
    if request.method not in SAFE_METHODS and not hmac.compare_digest(
            request.headers.get("x-csrf-token", "").encode(), s["csrf"].encode()):
        raise HTTPException(403, "Invalid CSRF token")
    return s


def current_user(s: dict = Depends(session)) -> dict:
    return s["user"]


def admin_user(user: dict = Depends(current_user)) -> dict:
    if user["role"] != "admin":
        raise HTTPException(403, "Administrator access required")
    return user


def _client_header(request: Request) -> None:
    # A custom header can't be sent cross-site without a CORS preflight, which our allow-list refuses.
    if request.headers.get("x-requested-with") != "docmind":
        raise HTTPException(403, "Missing client header")


def _too_many(seconds: int):
    raise HTTPException(429, "Too many attempts. Please try again later.", headers={"Retry-After": str(seconds)})


# ------------------------------------------------------------------ models

class Credentials(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(max_length=128)


class SignupReq(Credentials):
    name: str = Field(max_length=200)
    login: bool = True  # False: only create the account; the user signs in separately


class LoginReq(Credentials):
    remember: bool = False


class MfaReq(BaseModel):
    mfa_token: str = Field(max_length=200)
    code: str = Field(max_length=32)
    remember: bool = False


class EmailReq(BaseModel):
    email: str = Field(max_length=254)


class ResetReq(BaseModel):
    token: str = Field(max_length=200)
    password: str = Field(max_length=128)


class ChangeReq(BaseModel):
    current_password: str = Field(max_length=128)
    new_password: str = Field(max_length=128)


class PasswordReq(BaseModel):
    password: str = Field(max_length=128)


class CodeReq(BaseModel):
    code: str = Field(max_length=32)


class PasswordCodeReq(BaseModel):
    password: str = Field(max_length=128)
    code: str | None = Field(None, max_length=32)


# ----------------------------------------------------------------- helpers

def _start(request: Request, response: Response, uid: int, remember: bool = False) -> dict:
    token, csrf = auth.new_session(uid, client_ip(request), request.headers.get("user-agent", ""), remember)
    # without "keep me signed in" no Max-Age is set, so the browser drops the cookie when it closes
    response.set_cookie(auth.COOKIE, token, max_age=auth.ABSOLUTE if remember else None, httponly=True, samesite="lax",
                        secure=_secure_cookie(request), path="/")
    return {"user": auth.public_user(uid), "csrf": csrf}


def _reauth(user: dict, password: str, request: Request, code: str | None = None, need_code: bool = False) -> None:
    """Re-checks the password (and 2FA code when required) before a sensitive action, with its own lockout."""
    key = f"reauth:{user['id']}"
    wait = auth.locked_for(key)
    if wait:
        _too_many(wait)
    row = auth.user_by_id(user["id"])
    ok = auth.verify_password(row["password_hash"], password)
    if ok and need_code:
        ok = auth.verify_second_factor(user["id"], code or "")
    if not ok:
        auth.hit(key, 5, 900, 900)
        auth.audit(user["id"], "reauth_failed", client_ip(request))
        raise HTTPException(401, "Incorrect password or code.")
    auth.clear(key)


def _password_or_400(password: str, email: str) -> None:
    problem = auth.check_password(password, email)
    if problem:
        raise HTTPException(400, problem)


# ------------------------------------------------------------------ routes

@router.get("/config")
def public_config():
    return {"signup_open": auth.signup_open(), "reset_enabled": auth.mail_enabled()}


@router.post("/signup", dependencies=[Depends(_client_header)])
def signup(req: SignupReq, request: Request, response: Response):
    ip = client_ip(request)
    wait = auth.locked_for(f"signup:ip:{ip}")
    if wait:
        _too_many(wait)
    auth.hit(f"signup:ip:{ip}", 20, 3600, 3600)
    if not auth.signup_open():
        raise HTTPException(403, "Signups are closed on this server.")
    name = auth.norm_name(req.name)
    if not name:
        raise HTTPException(400, "Enter your full name (up to 80 characters).")
    email = auth.norm_email(req.email)
    if not email:
        raise HTTPException(400, "Enter a valid email address.")
    _password_or_400(req.password, email)
    try:
        user = auth.create_user(email, req.password, name)
    except ValueError:
        raise HTTPException(409, "An account with this email already exists.")
    except PermissionError:
        raise HTTPException(403, "Signups are closed on this server.")
    auth.audit(user["id"], "signup", ip)
    if not req.login:
        return {"ok": True}
    return _start(request, response, user["id"])


@router.post("/login", dependencies=[Depends(_client_header)])
def login(req: LoginReq, request: Request, response: Response):
    ip, email = client_ip(request), req.email.strip().lower()  # "email" carries an email address or a full name
    # per (account, ip) stops guessing from one place without letting a stranger lock the real user out;
    # the account-wide and ip-wide limits stop distributed guessing
    pair, acct, byip = f"login:pair:{email}|{ip}", f"login:acct:{email}", f"login:ip:{ip}"
    wait = auth.locked_for(pair, acct, byip)
    if wait:
        _too_many(wait)
    # an email matches one account; a full name can match a few, so the password decides which one it is
    rows = auth.users_by_login(email)
    hits = [r for r in rows if auth.verify_password(r["password_hash"], req.password)]
    if len(hits) > 1:  # same name and same password on several accounts: never guess which one is meant
        raise HTTPException(401, "More than one account has this name. Sign in with your email address instead.")
    row = hits[0] if hits else None
    if not rows:
        auth.verify_password(None, req.password)  # same work for unknown accounts
    if not row:
        auth.hit(pair, 5, 900, 900)
        auth.hit(acct, 25, 3600, 3600)
        auth.hit(byip, 40, 900, 900)
        for r in rows:
            auth.audit(r["id"], "login_failed", ip)
        raise HTTPException(401, "Invalid email, name or password.")
    auth.clear(pair)
    if auth.needs_rehash(row["password_hash"]):
        auth.set_password(row["id"], req.password)
    if row["totp_secret"]:
        return {"mfa_required": True, "mfa_token": auth.mfa_begin(row["id"])}
    auth.audit(row["id"], "login", ip)
    return _start(request, response, row["id"], req.remember)


@router.post("/login/mfa", dependencies=[Depends(_client_header)])
def login_mfa(req: MfaReq, request: Request, response: Response):
    ip = client_ip(request)
    uid = auth.mfa_user(req.mfa_token)
    keys = [f"mfa:ip:{ip}"] + ([f"mfa:user:{uid}"] if uid else [])
    wait = auth.locked_for(*keys)
    if wait:
        _too_many(wait)
    if auth.mfa_complete(req.mfa_token, req.code) is None:
        auth.hit(f"mfa:ip:{ip}", 30, 900, 900)
        if uid:  # counted per user as well, so re-logging-in can't reset the guess budget
            auth.hit(f"mfa:user:{uid}", 10, 900, 900)
            auth.audit(uid, "mfa_failed", ip)
        raise HTTPException(401, "Invalid or expired code. Sign in again if it keeps failing.")
    auth.clear(f"mfa:user:{uid}")
    auth.audit(uid, "login", ip)
    return _start(request, response, uid, req.remember)


@router.post("/logout")
def logout(response: Response, s: dict = Depends(session)):
    auth.revoke_session(s["sid"], s["user"]["id"])
    response.delete_cookie(auth.COOKIE, path="/")
    return {"ok": True}


@router.get("/me")
def me(s: dict = Depends(session)):
    u = s["user"]
    return {"user": u, "csrf": s["csrf"], "recovery_codes_left": auth.recovery_remaining(u["id"]) if u["totp_enabled"] else 0}


def _send_reset(email: str) -> None:
    r = auth.reset_begin(email)
    if r:
        link = f"{config.PUBLIC_URL}/?reset={r[1]}"
        if not auth.mail_enabled():  # no mail server: the link is shown in the terminal running DocMind
            print(f"\n[DocMind] Password reset link for {r[0]} (valid 30 minutes):\n          {link}\n", flush=True)
            return
        auth.send_mail(r[0], "Reset your DocMind password",
                       f"Someone asked to reset the password for this DocMind account.\n\nOpen this link within 30 minutes "
                       f"to choose a new password:\n{link}\n\nIf you didn't ask for this, ignore this email — your password "
                       f"stays unchanged.")


@router.post("/password/forgot", dependencies=[Depends(_client_header)])
def forgot_password(req: EmailReq, request: Request, bg: BackgroundTasks):
    ip = client_ip(request)
    wait = auth.locked_for(f"reset:ip:{ip}")
    if wait:
        _too_many(wait)
    auth.hit(f"reset:ip:{ip}", 10, 3600, 3600)
    email = auth.norm_email(req.email)
    if email and not auth.locked_for(f"reset:acct:{email}"):
        auth.hit(f"reset:acct:{email}", 3, 3600, 3600)
        bg.add_task(_send_reset, email)  # off the request path so timing doesn't reveal whether the account exists
    return {"ok": True}  # identical answer whether or not the account exists


@router.post("/password/reset", dependencies=[Depends(_client_header)])
def reset_password(req: ResetReq, request: Request):
    ip = client_ip(request)
    wait = auth.locked_for(f"resettry:ip:{ip}")
    if wait:
        _too_many(wait)
    u = auth.reset_peek(req.token)
    if not u:
        auth.hit(f"resettry:ip:{ip}", 20, 3600, 3600)
        raise HTTPException(400, "This reset link is invalid or has expired.")
    _password_or_400(req.password, u["email"])
    uid = auth.reset_consume(req.token, req.password)
    if uid is None:
        raise HTTPException(400, "This reset link is invalid or has expired.")
    auth.audit(uid, "password_reset", ip)
    return {"ok": True}  # 2FA, if enabled, is still required at the next sign-in


@router.post("/password/change")
def change_password(req: ChangeReq, request: Request, s: dict = Depends(session)):
    user = s["user"]
    _reauth(user, req.current_password, request)
    _password_or_400(req.new_password, user["email"])
    auth.set_password(user["id"], req.new_password)
    auth.revoke_user_sessions(user["id"], keep=s["sid"])
    auth.audit(user["id"], "password_changed", client_ip(request))
    return {"ok": True}


class ProfileReq(BaseModel):
    name: str = Field(max_length=200)


@router.post("/profile")
def update_profile(req: ProfileReq, request: Request, s: dict = Depends(session)):
    uid = s["user"]["id"]
    name = auth.norm_name(req.name)
    if not name:
        raise HTTPException(400, "Enter your full name (up to 80 characters).")
    auth.set_name(uid, name)
    auth.audit(uid, "profile_updated", client_ip(request))
    return {"user": auth.public_user(uid)}


@router.post("/2fa/setup")
def totp_setup(req: PasswordReq, request: Request, user: dict = Depends(current_user)):
    if user["totp_enabled"]:
        raise HTTPException(400, "Two-factor authentication is already enabled.")
    _reauth(user, req.password, request)
    return auth.totp_begin(user["id"], user["email"])


@router.post("/2fa/enable")
def totp_enable(req: CodeReq, request: Request, s: dict = Depends(session)):
    user = s["user"]
    key = f"reauth:{user['id']}"
    wait = auth.locked_for(key)
    if wait:
        _too_many(wait)
    codes = auth.totp_confirm(user["id"], req.code)
    if codes is None:
        auth.hit(key, 5, 900, 900)
        raise HTTPException(400, "That code is not valid. Check the time on your phone and try the next code.")
    auth.revoke_user_sessions(user["id"], keep=s["sid"])
    auth.audit(user["id"], "2fa_enabled", client_ip(request))
    return {"recovery_codes": codes}


@router.post("/2fa/disable")
def totp_disable(req: PasswordCodeReq, request: Request, s: dict = Depends(session)):
    user = s["user"]
    if not user["totp_enabled"]:
        raise HTTPException(400, "Two-factor authentication is not enabled.")
    _reauth(user, req.password, request, req.code, need_code=True)
    auth.totp_disable(user["id"])
    auth.revoke_user_sessions(user["id"], keep=s["sid"])
    auth.audit(user["id"], "2fa_disabled", client_ip(request))
    return {"ok": True}


@router.get("/sessions")
def sessions(s: dict = Depends(session)):
    return [{**x, "current": x["id"] == s["sid"]} for x in auth.list_sessions(s["user"]["id"])]


@router.delete("/sessions")
def revoke_other_sessions(s: dict = Depends(session)):
    auth.revoke_user_sessions(s["user"]["id"], keep=s["sid"])
    return {"ok": True}


@router.get("/activity")
def activity(user: dict = Depends(current_user)):
    return auth.activity(user["id"])


@router.post("/account/delete")
def delete_account(req: PasswordCodeReq, request: Request, response: Response, user: dict = Depends(current_user)):
    _reauth(user, req.password, request, req.code, need_code=user["totp_enabled"])
    for m in store.list_docs(user["id"]):
        store.delete(m["id"])
    auth.delete_user(user["id"])
    response.delete_cookie(auth.COOKIE, path="/")
    return {"ok": True}
