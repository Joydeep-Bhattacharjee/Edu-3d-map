"""Sign-in (dev mode), the current user, and wrong-status reports."""

from __future__ import annotations

from datetime import timedelta

from fastapi import APIRouter
from sqlalchemy import func, select

from app.auth import email_allowed, issue_dev_token
from app.deps import DbDep, SettingsDep, UserDep
from app.errors import AppError, not_found
from app.models import Report, Room, User, utcnow
from app.schemas import DevLoginIn, MeOut, ReportIn, ReportOut, TokenOut
from app.services.uploads import lock_user

router = APIRouter(tags=["account"])


@router.post("/auth/dev-login", response_model=TokenOut)
def dev_login(body: DevLoginIn, settings: SettingsDep) -> TokenOut:
    """Local development only. In production, Supabase Auth signs users in."""
    if settings.auth_mode != "dev":
        raise not_found("Endpoint")
    if not email_allowed(settings, body.email):
        raise AppError(403, "email_not_allowed", "Sign in with your university email address")
    token, ttl = issue_dev_token(settings, body.email)
    return TokenOut(access_token=token, expires_in=ttl)


@router.get("/me", response_model=MeOut)
def me(user: UserDep) -> User:
    return user


@router.post("/reports", response_model=ReportOut, status_code=201)
def create_report(body: ReportIn, db: DbDep, settings: SettingsDep, user: UserDep) -> Report:
    if db.get(Room, body.room_id) is None:
        raise not_found("Room")
    lock_user(db, user.id)
    since = utcnow() - timedelta(hours=1)
    recent = db.scalar(
        select(func.count()).select_from(Report).where(Report.user_id == user.id, Report.created_at >= since)
    )
    if (recent or 0) >= settings.reports_per_hour:
        raise AppError(429, "rate_limited", "Too many reports. Try again in an hour.")
    report = Report(room_id=body.room_id, user_id=user.id, note=body.note.strip())
    db.add(report)
    db.commit()
    return report
