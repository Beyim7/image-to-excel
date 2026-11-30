"""BEY!M FastAPI application entry point."""
from __future__ import annotations

import logging
import threading
import time

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware

from app.core.config import settings
from app.routers import auth, conversions, tools, uploads

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(levelname)s %(message)s")
logger = logging.getLogger("beyim")

app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    docs_url="/api/docs",
    openapi_url="/api/openapi.json",
)

if settings.cors_origin_list:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
app.add_middleware(GZipMiddleware, minimum_size=1024)

app.include_router(auth.router)
app.include_router(uploads.router)
app.include_router(conversions.router)
app.include_router(tools.router)


@app.get("/api/health")
def health():
    from app.services.translate import is_configured

    return {
        "ok": True,
        "app": settings.app_name,
        "version": settings.app_version,
        "env": settings.env,
        "limits": {
            "max_upload_mb": settings.max_upload_mb,
            "max_files": settings.max_files_per_conversion,
            "max_pdf_pages": settings.max_pdf_pages,
            "conversions_per_hour": settings.max_conversions_per_hour,
        },
        "integrations": {"translation": is_configured(), "google_login": bool(settings.google_client_id)},
    }


@app.get("/api/config")
def public_config():
    """Public, non-sensitive configuration the frontend needs."""
    from app.services.translate import is_configured

    return {
        "max_upload_mb": settings.max_upload_mb,
        "max_files_per_conversion": settings.max_files_per_conversion,
        "max_pdf_pages": settings.max_pdf_pages,
        "google_login_enabled": bool(settings.google_client_id and settings.google_client_secret),
        "translation_enabled": bool(is_configured()),
        "demo_login_enabled": settings.seed_demo_user,
    }


def _seed_demo_user() -> None:
    if not settings.seed_demo_user:
        return
    from app.core.security import hash_password
    from app.db import session_scope
    from app.models import User

    with session_scope() as db:
        existing = db.query(User).filter(User.email == settings.demo_email).first()
        if existing is None:
            db.add(
                User(
                    email=settings.demo_email,
                    name="Demo User",
                    password_hash=hash_password(settings.demo_password),
                )
            )
            logger.info("Seeded demo user %s", settings.demo_email)


def _cleanup_loop() -> None:
    """Background thread: purge expired files/conversions (retention window)."""
    import datetime as dt

    from app.db import session_scope
    from app.models import Conversion, FileAsset
    from app.services.storage import cleanup_expired_files, get_storage

    while True:
        time.sleep(6 * 3600)
        try:
            cleanup_expired_files()
            cutoff = dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=settings.retention_days)
            with session_scope() as db:
                old = db.query(Conversion).filter(Conversion.updated_at < cutoff).all()
                storage = get_storage()
                for conv in old:
                    for f in conv.files:
                        storage.delete(f.storage_key)
                        db.delete(f)
                    db.delete(conv)
            logger.info("Cleanup pass complete")
        except Exception:
            logger.exception("Cleanup failed")


@app.on_event("startup")
def startup() -> None:
    from app.models import init_db

    init_db()
    _seed_demo_user()
    threading.Thread(target=_cleanup_loop, daemon=True).start()
    logger.info("BEY!M backend ready")
