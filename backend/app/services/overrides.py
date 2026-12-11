"""Checks on one-off changes to a room's day (PRD F5)."""

from __future__ import annotations

from datetime import date, time

from sqlalchemy.orm import Session

from app.errors import AppError
from app.services.availability_rules import to_minutes
from app.services.semesters import active_semester, calendar_rules


def ensure_shown_on_map(db: Session, calendar: str, day: date, start: time, end: time) -> None:
    """Closed days and hours win over every booking, so a makeup class there would be saved and
    then never shown. A date without an active semester is fine: next term may not exist yet."""
    semester = active_semester(db, calendar, day)
    if semester is None:
        return
    rules = calendar_rules(semester)
    closed = rules.closed_reason(day)
    if closed:
        raise AppError(
            422,
            "closed_day",
            f"The campus is closed on {day:%d %b %Y} ({closed}), so the map would still show the room as closed. "
            "Choose another date.",
        )
    if to_minutes(end) <= rules.opens_at or to_minutes(start) >= rules.closes_at:
        raise AppError(
            422,
            "outside_hours",
            f"That is outside opening hours ({semester.opens_at:%H:%M} to {semester.closes_at:%H:%M}), "
            "so the map would still show the room as closed.",
        )
