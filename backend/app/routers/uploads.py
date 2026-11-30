"""Secure upload endpoint: extension + magic-byte validation, size limits, per-user storage."""
from __future__ import annotations

import os
from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from sqlalchemy.orm import Session

from app.core.config import (
    DOCUMENT_EXTENSIONS,
    IMAGE_EXTENSIONS,
    MAGIC_SIGNATURES,
    SPREADSHEET_EXTENSIONS,
    settings,
)
from app.db import get_db
from app.deps import get_current_user
from app.models import FileAsset, User
from app.schemas import UploadOut
from app.services.storage import get_storage

router = APIRouter(prefix="/api", tags=["uploads"])

ALLOWED_EXTENSIONS = IMAGE_EXTENSIONS | DOCUMENT_EXTENSIONS | SPREADSHEET_EXTENSIONS


def _sniff_magic(data: bytes) -> str | None:
    for name, sig, offset in MAGIC_SIGNATURES:
        if data[offset : offset + len(sig)] == sig:
            if name == "webp":
                if data[8:12] == b"WEBP":
                    return name
                continue
            return name
    return None


def validate_upload(filename: str, data: bytes) -> str:
    """Returns the canonical extension. Raises HTTPException on any violation."""
    ext = Path(filename).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"'{ext or 'unknown'}' files are not supported. Allowed: JPG, PNG, WEBP, HEIC, PDF, XLSX.",
        )
    if len(data) == 0:
        raise HTTPException(status_code=400, detail="The file is empty")
    if len(data) > settings.max_upload_bytes:
        raise HTTPException(
            status_code=413,
            detail=f"File is larger than the {settings.max_upload_mb} MB limit",
        )
    kind = _sniff_magic(data[:64])
    if kind is None:
        raise HTTPException(status_code=400, detail="File content does not match a supported format")
    if kind == "xlsx" and ext not in SPREADSHEET_EXTENSIONS:
        raise HTTPException(status_code=400, detail="Suspicious file: content is not a valid image or PDF")
    if kind in ("jpeg", "png", "webp", "heic", "heif", "mif1", "heix") and ext not in IMAGE_EXTENSIONS:
        raise HTTPException(status_code=400, detail="Suspicious file: content does not match the extension")
    if kind == "pdf" and ext not in DOCUMENT_EXTENSIONS:
        raise HTTPException(status_code=400, detail="Suspicious file: content does not match the extension")
    return ext


def save_upload(db: Session, user: User, upload: UploadFile, conversion_id: str | None = None) -> FileAsset:
    filename = os.path.basename(upload.filename or "upload")
    data = upload.file.read()
    ext = validate_upload(filename, data)
    storage = get_storage()
    key, size = storage.save("uploads", data, ext=ext)
    mime = upload.content_type or "application/octet-stream"
    extra: dict = {}
    if ext == ".pdf":
        try:
            import fitz

            doc = fitz.open(stream=data, filetype="pdf")
            extra["page_count"] = min(doc.page_count, settings.max_pdf_pages)
            extra["total_pages"] = doc.page_count
            doc.close()
        except Exception:
            extra["page_count"] = 1
    else:
        import cv2
        import numpy as np

        try:
            from app.services.vision import decode_image

            img = decode_image(data)
            if img is not None:
                extra["width"], extra["height"] = int(img.shape[1]), int(img.shape[0])
        except Exception:
            pass
    asset = FileAsset(
        user_id=user.id,
        conversion_id=conversion_id,
        kind="upload",
        storage_key=key,
        filename=filename[:255],
        mime=mime,
        size=size,
        extra=extra,
    )
    db.add(asset)
    db.commit()
    db.refresh(asset)
    return asset


@router.post("/upload", response_model=list[UploadOut])
def upload(files: list[UploadFile] = File(...), user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if len(files) > settings.max_files_per_conversion:
        raise HTTPException(
            status_code=400,
            detail=f"Maximum {settings.max_files_per_conversion} files per upload",
        )
    out = []
    for f in files:
        try:
            asset = save_upload(db, user, f)
        except HTTPException:
            raise
        except Exception:
            raise HTTPException(status_code=500, detail=f"Failed to store '{f.filename}'")
        out.append(
            UploadOut(
                id=asset.id,
                filename=asset.filename,
                size=asset.size,
                mime=asset.mime,
                kind=asset.kind,
                extra=asset.extra or {},
            )
        )
    return out


@router.get("/upload/{file_id}/file")
def get_upload(file_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Serve an uploaded file (pre-conversion preview thumbnails etc.)."""
    from fastapi.responses import Response

    asset = db.get(FileAsset, file_id)
    if asset is None or asset.user_id != user.id or asset.kind != "upload":
        raise HTTPException(status_code=404, detail="File not found")
    data = get_storage().open(asset.storage_key)
    ext = Path(asset.storage_key).suffix.lower()
    mime = asset.mime or ("image/jpeg" if ext in (".jpg", ".jpeg") else "application/octet-stream")
    return Response(content=data, media_type=mime, headers={"Cache-Control": "private, max-age=3600"})


@router.delete("/upload/{file_id}")
def delete_upload(file_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    asset = db.get(FileAsset, file_id)
    if asset is None or asset.user_id != user.id:
        raise HTTPException(status_code=404, detail="File not found")
    if asset.conversion_id:
        raise HTTPException(status_code=400, detail="File belongs to a conversion and cannot be deleted separately")
    get_storage().delete(asset.storage_key)
    db.delete(asset)
    db.commit()
    return {"ok": True}
