"""FastAPI dependencies: settings, database session, current user and role checks.

Endpoints are plain `def` (not async) because they use a synchronous SQLAlchemy
session; FastAPI runs them in a worker thread so the event loop never blocks.
"""

from __future__ import annotations

from collections.abc import Callable, Iterator
from typing import Annotated

from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.auth import decode_token, user_from_claims
from app.config import Settings
from app.domain import ROLE_RANK, Role
from app.errors import AppError
from app.models import User

_bearer = HTTPBearer(auto_error=False)


def get_settings_dep(request: Request) -> Settings:
    return request.app.state.settings


def get_db(request: Request) -> Iterator[Session]:
    with request.app.state.session_factory() as db:
        yield db


SettingsDep = Annotated[Settings, Depends(get_settings_dep)]
DbDep = Annotated[Session, Depends(get_db)]


def optional_user(
    db: DbDep,
    settings: SettingsDep,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
) -> User | None:
    if credentials is None:
        return None
    claims = decode_token(settings, credentials.credentials)
    return user_from_claims(db, settings, claims)


def current_user(user: Annotated[User | None, Depends(optional_user)]) -> User:
    if user is None:
        raise AppError(401, "not_signed_in", "Sign in with your university email to continue")
    return user


def require_role(role: Role) -> Callable[[User], User]:
    def check(user: Annotated[User, Depends(current_user)]) -> User:
        if ROLE_RANK[Role(user.role)] < ROLE_RANK[role]:
            raise AppError(403, "forbidden", f"This needs the {role} role")
        return user

    return check


def is_staff(user: User | None) -> bool:
    return user is not None and ROLE_RANK[Role(user.role)] >= ROLE_RANK[Role.MODERATOR]


OptionalUserDep = Annotated[User | None, Depends(optional_user)]
UserDep = Annotated[User, Depends(current_user)]
ModeratorDep = Annotated[User, Depends(require_role(Role.MODERATOR))]
AdminDep = Annotated[User, Depends(require_role(Role.ADMIN))]
