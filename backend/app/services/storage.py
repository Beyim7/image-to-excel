"""File storage abstraction: local disk for development, S3-compatible for production."""
from __future__ import annotations

import shutil
import uuid
from pathlib import Path
from typing import BinaryIO, Optional

from app.core.config import settings


class LocalStorage:
    def __init__(self, root: Path):
        self.root = root
        (self.root / "uploads").mkdir(parents=True, exist_ok=True)
        (self.root / "results").mkdir(parents=True, exist_ok=True)

    def save(self, kind: str, data: BinaryIO | bytes, ext: str = "") -> tuple[str, int]:
        """Persist bytes; returns (storage_key, size)."""
        if hasattr(data, "read"):
            payload = data.read()
        else:
            payload = data
        key = f"{kind}/{uuid.uuid4().hex}{ext}"
        path = self._path(key)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(payload)
        return key, len(payload)

    def open(self, key: str) -> bytes:
        return self._path(key).read_bytes()

    def exists(self, key: str) -> bool:
        return self._path(key).exists()

    def path(self, key: str) -> Path:
        return self._path(key)

    def delete(self, key: str) -> None:
        path = self._path(key)
        if path.exists():
            path.unlink()

    def _path(self, key: str) -> Path:
        key = key.replace("\\", "/").lstrip("/")
        # Prevent path traversal.
        if ".." in key.split("/"):
            raise ValueError("Invalid storage key")
        return self.root / key


class S3Storage(LocalStorage):
    """S3-compatible storage (AWS S3, MinIO, R2, Spaces...).

    Falls back to local disk when boto3/bucket is unavailable so development never breaks.
    """

    def __init__(self):
        super().__init__(settings.data_dir)
        self.bucket = settings.s3_bucket
        self._client = None

    @property
    def client(self):
        if self._client is None:
            import boto3  # lazy import; optional dependency at runtime

            self._client = boto3.client(
                "s3",
                region_name=settings.s3_region or None,
                endpoint_url=settings.s3_endpoint_url or None,
                aws_access_key_id=settings.s3_access_key_id or None,
                aws_secret_access_key=settings.s3_secret_access_key or None,
            )
        return self._client

    def save(self, kind: str, data: BinaryIO | bytes, ext: str = "") -> tuple[str, int]:
        if hasattr(data, "read"):
            payload = data.read()
        else:
            payload = data
        key = f"{kind}/{uuid.uuid4().hex}{ext}"
        try:
            self.client.put_object(Bucket=self.bucket, Key=key, Body=payload)
            return key, len(payload)
        except Exception:
            # Degrade gracefully to local storage.
            return super().save(kind, payload, ext=ext)

    def open(self, key: str) -> bytes:
        try:
            obj = self.client.get_object(Bucket=self.bucket, Key=key)
            return obj["Body"].read()
        except Exception:
            return super().open(key)

    def delete(self, key: str) -> None:
        try:
            self.client.delete_object(Bucket=self.bucket, Key=key)
        except Exception:
            super().delete(key)
        super().delete(key)  # also try local copy


_storage: Optional[LocalStorage] = None


def get_storage() -> LocalStorage:
    global _storage
    if _storage is None:
        if settings.storage_backend == "s3" and settings.s3_bucket:
            _storage = S3Storage()
        else:
            _storage = LocalStorage(settings.data_dir)
    return _storage


def cleanup_expired_files() -> None:
    """Remove local files older than the retention window (best-effort)."""
    import time

    cutoff = time.time() - settings.retention_days * 86400
    for sub in ("uploads", "results"):
        folder = settings.data_dir / sub
        if not folder.exists():
            continue
        for f in folder.iterdir():
            try:
                if f.is_file() and f.stat().st_mtime < cutoff:
                    f.unlink()
            except OSError:
                pass
