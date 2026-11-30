"""Password hashing, JWT issuing/verification and signed download tokens."""
from __future__ import annotations

import datetime as dt
import hmac
import hashlib
import uuid

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError, InvalidHashError

from app.core.config import settings

_hasher = PasswordHasher()

SIGNING_SECRET = hashlib.sha256(f"{settings.jwt_secret}:downloads".encode()).hexdigest()


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return _hasher.verify(password_hash, password)
    except (VerifyMismatchError, InvalidHashError, ValueError):
        return False


def create_access_token(user_id: str, email: str) -> str:
    now = dt.datetime.now(dt.timezone.utc)
    payload = {
        "sub": user_id,
        "email": email,
        "iat": now,
        "exp": now + dt.timedelta(days=settings.jwt_expire_days),
        "jti": uuid.uuid4().hex,
    }
    return jwt.encode(payload, settings.jwt_secret, algorithm=settings.jwt_algorithm)


def decode_access_token(token: str) -> dict | None:
    try:
        payload = jwt.decode(token, settings.jwt_secret, algorithms=[settings.jwt_algorithm])
        if "sub" not in payload:
            return None
        return payload
    except jwt.ExpiredSignatureError:
        return None
    except jwt.InvalidTokenError:
        return None


def sign_download_token(conversion_id: str, ttl_seconds: int = 600) -> str:
    """HMAC-signed, expiring token so download URLs can be shared safely."""
    exp = int(dt.datetime.now(dt.timezone.utc).timestamp()) + ttl_seconds
    payload = f"{conversion_id}.{exp}"
    sig = hmac.new(SIGNING_SECRET.encode(), payload.encode(), hashlib.sha256).hexdigest()
    return f"{exp}.{sig}"


def verify_download_token(conversion_id: str, token: str) -> bool:
    try:
        exp_s, sig = token.split(".", 1)
        exp = int(exp_s)
    except (ValueError, AttributeError):
        return False
    if exp < int(dt.datetime.now(dt.timezone.utc).timestamp()):
        return False
    payload = f"{conversion_id}.{exp}"
    expected = hmac.new(SIGNING_SECRET.encode(), payload.encode(), hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, sig)
