"""App factory. Run with: uvicorn app.main:create_app --factory --reload"""

from __future__ import annotations

import asyncio
import logging
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager

from anyio import CapacityLimiter
from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import Engine
from sqlalchemy.orm import Session, sessionmaker

from app.config import Settings, get_settings
from app.db import Base, assert_schema_current, make_engine, make_session_factory
from app.errors import AppError, app_error_handler
from app.routers import account, admin, campus_data, moderation, public, sections, uploads
from app.routers.admin import MAX_CSV_BYTES
from app.services.uploads import purge_raw_files

logger = logging.getLogger("campus_twin")

API_PREFIX = "/api/v1"
SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
}
# The API only returns JSON, so nothing in an answer may ever run or be framed.
API_CONTENT_POLICY = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
DOCS_PATHS = ("/docs", "/redoc")  # development only; Swagger UI needs its scripts
GZIP_MIN_BYTES = 1024
# Room for multipart boundaries and form fields around the largest allowed file.
MULTIPART_OVERHEAD_BYTES = 64 * 1024


def _body_too_large(request: Request, limit: int) -> JSONResponse | None:
    """Refuse oversized bodies from the headers alone, before FastAPI spools them to disk
    and before authentication. A chunked body has no length to check: refuse it. Browsers
    always send a length."""
    if request.method not in ("POST", "PUT", "PATCH"):
        return None
    length = request.headers.get("content-length")
    if length is None:
        if "transfer-encoding" in request.headers:
            return _error(411, "length_required", "Send the request with a Content-Length header")
        return None
    if not length.isdigit() or int(length) > limit:
        return _error(413, "file_too_large", f"Requests must be {limit // (1024 * 1024)} MB or smaller")
    return None


def _error(status: int, code: str, message: str) -> JSONResponse:
    return JSONResponse(status_code=status, content={"detail": {"code": code, "message": message}})


def _purge_once(session_factory: sessionmaker[Session], settings: Settings) -> None:
    with session_factory() as db:
        removed = purge_raw_files(db, settings)
        if removed:
            logger.info("Deleted %s raw routine PDFs", removed)


async def _purge_loop(session_factory: sessionmaker[Session], settings: Settings) -> None:
    while True:
        try:
            await asyncio.to_thread(_purge_once, session_factory, settings)
        except Exception:
            logger.exception("Raw PDF purge failed")
        await asyncio.sleep(settings.raw_pdf_purge_interval_seconds)


def _prepare_schema(engine: Engine, settings: Settings) -> None:
    """Dev creates tables for one-command setup; production must be migrated (alembic upgrade head)."""
    if settings.auth_mode == "dev":
        Base.metadata.create_all(engine)
    else:
        assert_schema_current(engine)


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    engine = make_engine(settings.database_url, pool=settings.database_pool)
    _prepare_schema(engine, settings)
    session_factory = make_session_factory(engine)

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        if settings.auth_mode == "dev":
            logger.warning("CT_AUTH_MODE=dev: anyone can sign in with any allowed email. Never deploy this.")
        app.state.parse_limiter = CapacityLimiter(settings.parser_workers)
        purge_task = None
        if settings.raw_pdf_purge_interval_seconds > 0:
            purge_task = asyncio.create_task(_purge_loop(session_factory, settings))
        try:
            yield
        finally:
            if purge_task is not None:
                purge_task.cancel()
            engine.dispose()

    has_docs = settings.auth_mode == "dev"
    app = FastAPI(
        title="Campus Twin API",
        version="1.0.0",
        lifespan=lifespan,
        docs_url="/docs" if has_docs else None,
        redoc_url="/redoc" if has_docs else None,
        openapi_url="/openapi.json" if has_docs else None,
    )
    app.state.settings = settings
    app.state.session_factory = session_factory

    app.add_middleware(GZipMiddleware, minimum_size=GZIP_MIN_BYTES)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "PATCH", "DELETE"],
        allow_headers=["Authorization", "Content-Type"],
    )

    body_limit = max(settings.max_upload_bytes, MAX_CSV_BYTES) + MULTIPART_OVERHEAD_BYTES

    @app.middleware("http")
    async def security_headers(
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        rejected = _body_too_large(request, body_limit)
        response = rejected if rejected is not None else await call_next(request)
        for header, value in SECURITY_HEADERS.items():
            response.headers.setdefault(header, value)
        if not request.url.path.startswith(DOCS_PATHS):
            response.headers.setdefault("Content-Security-Policy", API_CONTENT_POLICY)
        return response

    app.add_exception_handler(AppError, app_error_handler)
    for module in (public, sections, account, uploads, moderation, admin, campus_data):
        app.include_router(module.router, prefix=API_PREFIX)

    @app.get("/healthz", include_in_schema=False)
    def health() -> dict[str, str]:
        return {"status": "ok"}

    return app
