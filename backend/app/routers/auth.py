"""Authentication: email/password (argon2), optional Google OAuth."""
from __future__ import annotations

import datetime as dt
import secrets

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import RedirectResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import create_access_token, hash_password, verify_password
from app.db import get_db
from app.deps import clear_auth_cookie, get_current_user, set_auth_cookie
from app.models import User
from app.schemas import UserCreate, UserLogin, UserOut, UserSettingsUpdate

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/register", response_model=UserOut)
def register(body: UserCreate, response: Response, db: Session = Depends(get_db)):
    email = body.email.lower().strip()
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=409, detail="An account with this email already exists")
    user = User(
        email=email,
        name=(body.name or email.split("@")[0]).strip()[:120],
        password_hash=hash_password(body.password),
    )
    db.add(user)
    db.commit()
    set_auth_cookie(response, create_access_token(user.id, user.email))
    return user


@router.post("/login", response_model=UserOut)
def login(body: UserLogin, response: Response, db: Session = Depends(get_db)):
    email = body.email.lower().strip()
    user = db.query(User).filter(User.email == email).first()
    if not user or not user.is_active or not verify_password(body.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    set_auth_cookie(response, create_access_token(user.id, user.email))
    return user


@router.post("/logout")
def logout(response: Response):
    clear_auth_cookie(response)
    return {"ok": True}


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(get_current_user)):
    return user


@router.put("/me", response_model=UserOut)
def update_me(body: UserSettingsUpdate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if body.name is not None:
        user.name = body.name.strip()[:120]
    s = dict(user.settings_json or {})
    for field in ("default_export_format", "default_table_type", "remove_empty_rows", "flag_low_confidence_threshold"):
        val = getattr(body, field)
        if val is not None:
            s[field] = val
    user.settings_json = s
    db.commit()
    db.refresh(user)
    return user


class PasswordChange(BaseModel):
    current_password: str
    new_password: str


@router.post("/password")
def change_password(body: PasswordChange, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if not verify_password(body.current_password, user.password_hash):
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    from pydantic import ValidationError
    from app.schemas import UserCreate

    try:
        UserCreate(email=user.email, password=body.new_password, name=user.name)
    except ValidationError as e:
        raise HTTPException(status_code=400, detail=e.errors()[0]["msg"])
    user.password_hash = hash_password(body.new_password)
    db.commit()
    return {"ok": True}


# ----------------------------------------------------------------- Google OAuth (optional)


@router.get("/google/start")
def google_start():
    """Redirect to Google's consent screen. Only available when configured."""
    if not (settings.google_client_id and settings.google_client_secret):
        raise HTTPException(status_code=501, detail="Google sign-in is not configured on this server")
    state = secrets.token_urlsafe(24)
    redirect_uri = settings.google_redirect_uri or "http://localhost:3000/api/auth/google/callback"
    from urllib.parse import quote

    url = (
        "https://accounts.google.com/o/oauth2/v2/auth"
        f"?client_id={settings.google_client_id}"
        f"&redirect_uri={quote(redirect_uri)}"
        "&response_type=code&scope=openid%20email%20profile&state={state}&prompt=select_account"
    )
    resp = RedirectResponse(url)
    resp.set_cookie("beyim_oauth_state", state, max_age=600, httponly=True, samesite="lax")
    return resp


@router.get("/google/callback")
def google_callback(request: Request, db: Session = Depends(get_db)):
    import httpx

    if not (settings.google_client_id and settings.google_client_secret):
        raise HTTPException(status_code=501, detail="Google sign-in is not configured on this server")
    code = request.query_params.get("code")
    state = request.query_params.get("state")
    cookie_state = request.cookies.get("beyim_oauth_state")
    if not code or not state or state != cookie_state:
        raise HTTPException(status_code=400, detail="Invalid OAuth state")
    token_resp = httpx.post(
        "https://oauth2.googleapis.com/token",
        data={
            "code": code,
            "client_id": settings.google_client_id,
            "client_secret": settings.google_client_secret,
            "redirect_uri": settings.google_redirect_uri or "http://localhost:3000/api/auth/google/callback",
            "grant_type": "authorization_code",
        },
        timeout=30,
    )
    if token_resp.status_code != 200:
        raise HTTPException(status_code=400, detail="Google token exchange failed")
    access = token_resp.json().get("access_token")
    info = httpx.get(
        "https://openidconnect.googleapis.com/v1/userinfo",
        headers={"Authorization": f"Bearer {access}"},
        timeout=30,
    ).json()
    email = str(info.get("email", "")).lower()
    if not email:
        raise HTTPException(status_code=400, detail="Google did not return an email address")
    user = db.query(User).filter(User.email == email).first()
    if not user:
        user = User(
            email=email,
            name=str(info.get("name") or email.split("@")[0])[:120],
            password_hash=hash_password(secrets.token_urlsafe(32)),
        )
        db.add(user)
        db.commit()
        db.refresh(user)
    token = create_access_token(user.id, user.email)
    target = request.query_params.get("redirect", "/dashboard")
    resp = RedirectResponse(target)
    set_auth_cookie(resp, token)
    resp.delete_cookie("beyim_oauth_state")
    return resp
