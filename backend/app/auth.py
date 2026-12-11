"""Token verification and user provisioning.

Production: Supabase Auth issues the JWT (magic link to a university email). The
API verifies signature, expiry, audience and issuer, then maps the email to a
local user and role. Dev mode: the API issues short-lived HS256 tokens itself.
"""

from __future__ import annotations

import logging
import time
from datetime import UTC, datetime, timedelta
from functools import lru_cache
from typing import Any

import jwt
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import Settings
from app.domain import Role
from app.errors import AppError
from app.models import User

logger = logging.getLogger(__name__)

DEV_ISSUER = "campus-twin-dev"
DEV_TOKEN_TTL = timedelta(hours=12)


def email_allowed(settings: Settings, email: str) -> bool:
    # Exactly one "@" and no spaces: "a@evil.com@example.edu" is not a university address.
    local, _, domain = email.lower().partition("@")
    if not local or not domain or "@" in domain or any(c.isspace() for c in email):
        return False
    if not settings.allowed_email_domains:
        return settings.auth_mode == "dev"
    return any(domain == d or domain.endswith("." + d) for d in settings.allowed_email_domains)


def issue_dev_token(settings: Settings, email: str) -> tuple[str, int]:
    if settings.auth_mode != "dev":
        raise AppError(404, "not_found", "Not found")
    now = datetime.now(UTC)
    claims = {
        "sub": f"dev:{email}",
        "email": email,
        "aud": settings.jwt_audience,
        "iss": DEV_ISSUER,
        "iat": now,
        "exp": now + DEV_TOKEN_TTL,
    }
    token = jwt.encode(claims, settings.jwt_secret, algorithm="HS256")
    return token, int(DEV_TOKEN_TTL.total_seconds())


JWKS_REFRESH_SECONDS = 60
_last_jwks_refresh: dict[str, float] = {}


@lru_cache(maxsize=4)
def _jwks_client(url: str) -> jwt.PyJWKClient:
    return jwt.PyJWKClient(url, cache_keys=True)


def _match_kid(keys: list[jwt.PyJWK], kid: str | None) -> jwt.PyJWK | None:
    return next((k for k in keys if k.key_id == kid), None)


def _jwks_signing_key(url: str, token: str) -> Any:
    """The key for the token's kid. An unknown kid refetches the key set at most once a
    minute, so tokens with random kids cannot make the API hammer the auth server."""
    kid = jwt.get_unverified_header(token).get("kid")
    client = _jwks_client(url)
    key = _match_kid(client.get_signing_keys(), kid)
    if key is None and time.monotonic() - _last_jwks_refresh.get(url, float("-inf")) >= JWKS_REFRESH_SECONDS:
        _last_jwks_refresh[url] = time.monotonic()
        key = _match_kid(client.get_signing_keys(refresh=True), kid)
    if key is None:
        raise jwt.PyJWKClientError("Unknown signing key")
    return key.key


def decode_token(settings: Settings, token: str) -> dict[str, Any]:
    issuer = DEV_ISSUER if settings.auth_mode == "dev" else settings.jwt_issuer
    options = {"require": ["exp", "sub", "aud", "iss"]}
    try:
        if settings.auth_mode == "supabase" and settings.supabase_jwks_url:
            key = _jwks_signing_key(settings.supabase_jwks_url, token)
            algorithms = ["RS256", "ES256"]
        else:
            key = settings.jwt_secret
            algorithms = ["HS256"]
        return jwt.decode(
            token,
            key,
            algorithms=algorithms,
            audience=settings.jwt_audience,
            issuer=issuer,
            options=options,
        )
    except jwt.PyJWTError as exc:
        raise AppError(401, "invalid_token", "Your session has expired. Sign in again.") from exc


def user_from_claims(db: Session, settings: Settings, claims: dict[str, Any]) -> User:
    email = str(claims.get("email") or "").strip().lower()
    if not email or not email_allowed(settings, email):
        raise AppError(403, "email_not_allowed", "Sign in with your university email address")
    user = db.scalars(select(User).where(User.email == email)).first()
    if user is None:
        user = _create_user(db, email)
    # Addresses in CT_ADMIN_EMAILS are always admins: removing them from the list is
    # the only way to demote them.
    if email in settings.admin_emails and user.role != Role.ADMIN:
        user.role = Role.ADMIN
        db.commit()
    return user


def _create_user(db: Session, email: str) -> User:
    """First sign-in. Two parallel first requests race on the unique email: the loser reuses the row."""
    user = User(email=email, role=Role.STUDENT)
    db.add(user)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        return db.scalars(select(User).where(User.email == email)).one()
    return user
