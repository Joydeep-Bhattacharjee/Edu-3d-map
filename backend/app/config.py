"""Runtime configuration, read from environment variables prefixed with CT_."""

from __future__ import annotations

import logging
import secrets
from functools import lru_cache
from pathlib import Path
from typing import Annotated, Literal

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

logger = logging.getLogger(__name__)

BACKEND_ROOT = Path(__file__).resolve().parent.parent
VAR_DIR = BACKEND_ROOT / "var"

CsvList = Annotated[list[str], NoDecode]
# "app": the API keeps its own connection pool (a long-running server, or Supabase's session pooler).
# "transaction": behind Supabase's transaction pooler (port 6543), e.g. on Vercel, where many short-lived
# copies of the API run: one fresh connection each time, and no prepared statements.
DatabasePool = Literal["app", "transaction"]


class Settings(BaseSettings):
    """All tunables in one place. Lists accept comma-separated values."""

    model_config = SettingsConfigDict(env_prefix="CT_", env_file=".env", extra="ignore")

    database_url: str = f"sqlite:///{(VAR_DIR / 'campus_twin.db').as_posix()}"
    database_pool: DatabasePool = "app"
    timezone: str = "Asia/Dhaka"
    cors_origins: CsvList = ["http://localhost:5173", "http://127.0.0.1:5173"]

    # Auth. "dev" issues local tokens for any allowed email: never use it in production.
    # It must be chosen explicitly (backend/.env.example does), so a deploy that forgets
    # CT_AUTH_MODE fails at startup instead of letting anyone sign in as anyone.
    auth_mode: Literal["dev", "supabase"] = "supabase"
    allow_dev_auth: bool = False  # only to use "dev" with a database server, e.g. a local Postgres
    jwt_secret: str = ""
    jwt_audience: str = "authenticated"
    jwt_issuer: str = ""  # e.g. https://<project>.supabase.co/auth/v1
    supabase_jwks_url: str = ""
    allowed_email_domains: CsvList = []
    admin_emails: CsvList = []

    # Product rules
    show_teacher_names: bool = False  # PRD 9: only if the university agrees
    coverage_threshold: float = Field(0.9, ge=0, le=1)
    # A section's routine counts toward coverage from this many classes a week, and from half
    # of what its department's sections usually have.
    min_section_classes: int = Field(3, ge=1)

    # Uploads (PRD F3)
    upload_dir: Path = VAR_DIR / "uploads"
    max_upload_bytes: int = Field(4 * 1024 * 1024, gt=0)  # under Vercel's 4.5 MB request limit
    max_pdf_pages: int = Field(10, gt=0)
    raw_pdf_retention_days: int = Field(14, gt=0)
    # How often the API deletes expired raw PDFs, starting at startup. 0 turns it off
    # (tests, or when a scheduled job calls purge_raw_files instead).
    raw_pdf_purge_interval_seconds: int = Field(3600, ge=0)
    uploads_per_hour: int = Field(5, gt=0)
    reports_per_hour: int = Field(10, gt=0)
    parser_timeout_seconds: int = Field(20, gt=0)
    parser_workers: int = Field(2, gt=0)  # PDFs read at the same time; the rest wait
    parser_memory_mb: int = Field(512, gt=0)

    @field_validator("cors_origins", "allowed_email_domains", "admin_emails", mode="before")
    @classmethod
    def _split_csv(cls, value: object) -> object:
        if isinstance(value, str):
            return [item.strip() for item in value.split(",") if item.strip()]
        return value

    @field_validator("upload_dir")
    @classmethod
    def _absolute(cls, value: Path) -> Path:
        return value.resolve()  # stored with each upload: the purge must find the file from any folder

    @model_validator(mode="after")
    def _check_auth(self) -> Settings:
        self.allowed_email_domains = [d.lower().lstrip("@") for d in self.allowed_email_domains]
        self.admin_emails = [e.lower() for e in self.admin_emails]
        if self.auth_mode == "supabase":
            if not (self.jwt_secret or self.supabase_jwks_url):
                raise ValueError(
                    "Set CT_SUPABASE_JWKS_URL (or CT_JWT_SECRET) when CT_AUTH_MODE=supabase. "
                    "For local development set CT_AUTH_MODE=dev, e.g. by copying backend/.env.example to backend/.env"
                )
            if not self.jwt_issuer:
                raise ValueError("Set CT_JWT_ISSUER when CT_AUTH_MODE=supabase")
            if not self.allowed_email_domains:
                raise ValueError("Set CT_ALLOWED_EMAIL_DOMAINS when CT_AUTH_MODE=supabase")
            return self
        if not self.is_sqlite and not self.allow_dev_auth:
            # A copied .env on a real server would let anyone sign in as the admin.
            raise ValueError(
                "CT_AUTH_MODE=dev lets anyone sign in as anyone, so it only works with SQLite. Set "
                "CT_AUTH_MODE=supabase, or CT_ALLOW_DEV_AUTH=true if this database is for development"
            )
        if not self.jwt_secret:
            # Dev only: a fresh secret per process, so tokens die on restart.
            self.jwt_secret = secrets.token_urlsafe(48)
        return self

    @property
    def is_sqlite(self) -> bool:
        return self.database_url.startswith("sqlite")


@lru_cache
def get_settings() -> Settings:
    return Settings()
