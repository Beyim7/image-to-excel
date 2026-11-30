"""Shared FastAPI dependencies: current user, rate limiting."""
from __future__ import annotations

import datetime as dt

from fastapi import Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import decode_access_token
from app.db import get_db
from app.models import RateEvent, User


def get_current_user(request: Request, db: Session = Depends(get_db)) -> User:
    token = request.cookies.get(settings.cookie_name)
    if not token:
        auth = request.headers.get("Authorization", "")
        if auth.startswith("Bearer "):
            token = auth[7:]
    if not token:
        raise HTTPException(status_code=401, detail="Not signed in")
    payload = decode_access_token(token)
    if not payload:
        raise HTTPException(status_code=401, detail="Session expired — please sign in again")
    user = db.get(User, payload["sub"])
    if user is None or not user.is_active:
        raise HTTPException(status_code=401, detail="Account not found")
    return user


def check_conversion_quota(db: Session, user: User) -> None:
    """Simple hourly quota to protect the service from abuse."""
    cutoff = dt.datetime.now(dt.timezone.utc) - dt.timedelta(hours=1)
    count = (
        db.query(RateEvent)
        .filter(RateEvent.user_id == user.id, RateEvent.created_at >= cutoff)
        .count()
    )
    if count >= settings.max_conversions_per_hour:
        raise HTTPException(
            status_code=429,
            detail=f"Hourly limit of {settings.max_conversions_per_hour} conversions reached. Please try again later.",
        )


def record_rate_event(db: Session, user: User, kind: str = "convert") -> None:
    db.add(RateEvent(user_id=user.id, kind=kind))


def set_auth_cookie(response, token: str) -> None:
    response.set_cookie(
        key=settings.cookie_name,
        value=token,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
        max_age=settings.jwt_expire_days * 86400,
        path="/",
    )


def clear_auth_cookie(response) -> None:
    response.delete_cookie(key=settings.cookie_name, path="/")
