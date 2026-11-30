"""Application configuration via environment variables (12-factor style)."""
from __future__ import annotations

import os
from pathlib import Path

from pydantic_settings import BaseSettings

BASE_DIR = Path(__file__).resolve().parent.parent.parent  # backend/


class Settings(BaseSettings):
    app_name: str = "BEY!M API"
    app_version: str = "1.0.0"
    env: str = "development"

    # --- Security ---
    jwt_secret: str = os.environ.get("JWT_SECRET", "dev-only-secret-" + "b3y1m" + "change-me-32bytes!!")
    jwt_algorithm: str = "HS256"
    jwt_expire_days: int = 7
    cookie_name: str = "beyim_token"
    cookie_secure: bool = os.environ.get("COOKIE_SECURE", "0") == "1"
    cors_origins: str = ""  # comma separated; empty = same-origin only

    # --- Database ---
    # PostgreSQL in production: postgresql+psycopg://user:pass@host/db
    # SQLite (default, zero-config for development).
    database_url: str = f"sqlite:///{BASE_DIR / 'data' / 'beyim.db'}"

    # --- Storage ---
    data_dir: Path = BASE_DIR / "data"
    storage_backend: str = "local"  # "local" | "s3"
    s3_bucket: str = ""
    s3_region: str = ""
    s3_endpoint_url: str = ""
    s3_access_key_id: str = ""
    s3_secret_access_key: str = ""

    # --- Limits ---
    max_upload_mb: int = 25
    max_files_per_conversion: int = 20
    max_pdf_pages: int = 30
    max_conversions_per_hour: int = 40
    retention_days: int = 14

    # --- Feature flags / integrations (optional) ---
    deepl_api_key: str = ""  # enables spreadsheet translation when set
    openai_api_key: str = ""  # fallback translation provider (OpenAI-compatible)
    openai_base_url: str = ""  # override for OpenAI-compatible endpoints
    openai_model: str = "gpt-4o-mini"
    google_client_id: str = ""  # optional Google sign-in
    google_client_secret: str = ""
    google_redirect_uri: str = ""

    # --- Demo ---
    seed_demo_user: bool = True
    demo_email: str = "demo@beyim.app"
    demo_password: str = "beyim-demo-2024"

    model_config = {"env_file": ".env", "env_prefix": "BEYIM_"}

    @property
    def max_upload_bytes(self) -> int:
        return self.max_upload_mb * 1024 * 1024

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


settings = Settings()

settings.data_dir.mkdir(parents=True, exist_ok=True)
(settings.data_dir / "uploads").mkdir(parents=True, exist_ok=True)
(settings.data_dir / "results").mkdir(parents=True, exist_ok=True)

IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif"}
DOCUMENT_EXTENSIONS = {".pdf"}
SPREADSHEET_EXTENSIONS = {".xlsx", ".xls"}

# Magic-byte signatures used to validate uploads beyond trusting the extension/MIME.
MAGIC_SIGNATURES: list[tuple[str, bytes, int]] = [
    ("jpeg", b"\xff\xd8\xff", 0),
    ("png", b"\x89PNG\r\n\x1a\n", 0),
    ("webp", b"RIFF", 0),  # RIFF....WEBP verified separately
    ("heic", b"ftypheic", 4),
    ("heif", b"ftypheif", 4),
    ("heix", b"ftypheix", 4),
    ("mif1", b"ftypmif1", 4),  # HEIF still image (iPhone)
    ("pdf", b"%PDF-", 0),
    ("xlsx", b"PK\x03\x04", 0),  # zip container (xlsx/xls saved as zip)
]
