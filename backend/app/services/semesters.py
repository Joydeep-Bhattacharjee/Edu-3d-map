"""Semester lifecycle (PRD F4): draft -> active -> archived.

A calendar may have several active semesters with separate dates (this term and the
next one, prepared early); the date decides which one a request reads.
"""

from __future__ import annotations

from collections.abc import Iterable
from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.domain import SemesterStatus
from app.errors import AppError
from app.models import Semester, User
from app.services import audit
from app.services.availability_rules import CalendarRules, to_minutes

_ALLOWED_TRANSITIONS: dict[str, set[str]] = {
    SemesterStatus.DRAFT: {SemesterStatus.ACTIVE},
    SemesterStatus.ACTIVE: {SemesterStatus.ARCHIVED},
    SemesterStatus.ARCHIVED: set(),
}


def encode_weekend_days(days: Iterable[int]) -> str:
    return ",".join(str(d) for d in sorted(set(days)))


def calendar_rules(semester: Semester) -> CalendarRules:
    return CalendarRules(
        starts_on=semester.starts_on,
        ends_on=semester.ends_on,
        weekend_days=frozenset(semester.weekend_day_list),
        opens_at=to_minutes(semester.opens_at),
        closes_at=to_minutes(semester.closes_at),
        holidays={h.on_date: h.name for h in semester.holidays},
    )


def active_semester(db: Session, calendar: str, day: date) -> Semester | None:
    """The active semester of a calendar whose dates include the day. After its end: none."""
    return db.scalars(
        select(Semester)
        .where(
            Semester.calendar == calendar,
            Semester.status == SemesterStatus.ACTIVE,
            Semester.starts_on <= day,
            Semester.ends_on >= day,
        )
        .order_by(Semester.starts_on.desc(), Semester.id.desc())
    ).first()


def semester_for_view(
    db: Session,
    calendar: str,
    day: date,
    semester_id: int | None,
    include_drafts: bool,
    today: date,
) -> Semester | None:
    """The semester a request should read. Drafts are visible to staff only. An archived routine
    tells what was, never what is or will be: an old link must not call a room free now."""
    if semester_id is None:
        return active_semester(db, calendar, day)
    semester = db.get(Semester, semester_id)
    if semester is None or semester.calendar != calendar:
        raise AppError(404, "not_found", "Semester not found for this campus")
    if semester.status == SemesterStatus.DRAFT and not include_drafts:
        raise AppError(404, "not_found", "Semester not found for this campus")
    if semester.status == SemesterStatus.ARCHIVED and day >= today:
        return None
    return semester


def _overlapping_active(db: Session, semester: Semester) -> list[Semester]:
    return list(
        db.scalars(
            select(Semester).where(
                Semester.calendar == semester.calendar,
                Semester.status == SemesterStatus.ACTIVE,
                Semester.id != semester.id,
                Semester.starts_on <= semester.ends_on,
                Semester.ends_on >= semester.starts_on,
            )
        )
    )


def ensure_dates_free(db: Session, semester: Semester) -> None:
    """One active semester per calendar and day. Only activating a semester may replace another:
    a date typo must not archive a running term."""
    if semester.status != SemesterStatus.ACTIVE:
        return
    for other in _overlapping_active(db, semester):
        raise AppError(
            409,
            "semester_overlap",
            f"These dates overlap {other.name} ({other.starts_on} to {other.ends_on}), which is also active",
        )


def change_status(db: Session, semester: Semester, new_status: str, actor: User) -> None:
    if new_status == semester.status:
        return
    if new_status not in _ALLOWED_TRANSITIONS.get(semester.status, set()):
        raise AppError(
            409, "invalid_transition", f"Cannot move a semester from {semester.status} to {new_status}"
        )
    if new_status == SemesterStatus.ACTIVE:
        # Only a semester whose dates overlap is replaced. Activating next term early
        # must not archive the term that is running today.
        for previous in _overlapping_active(db, semester):
            previous.status = SemesterStatus.ARCHIVED
            audit.record(db, actor, "semester.archive", f"semester:{previous.id}", {"auto": True})
    semester.status = new_status
    audit.record(db, actor, f"semester.{new_status}", f"semester:{semester.id}")
