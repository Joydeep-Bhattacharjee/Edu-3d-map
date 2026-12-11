"""Application errors with a stable JSON shape: {"detail": {"code", "message", ...}}."""

from __future__ import annotations

from typing import Any

from fastapi import Request
from fastapi.responses import JSONResponse


class AppError(Exception):
    def __init__(self, status_code: int, code: str, message: str, **extra: Any) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.extra = extra


def not_found(what: str) -> AppError:
    return AppError(404, "not_found", f"{what} not found")


def forbidden(message: str = "You do not have access to this") -> AppError:
    return AppError(403, "forbidden", message)


async def app_error_handler(_request: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, AppError)
    body = {"code": exc.code, "message": exc.message, **exc.extra}
    return JSONResponse(status_code=exc.status_code, content={"detail": body})
