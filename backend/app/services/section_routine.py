"""My routine (PRD P1): one section's classes for a week of real dates, so that cancellations,
closed rooms and makeup classes of that week are in it."""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from datetime import date, timedelta

from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session

from app.domain import ACTIVE_SESSION_STATUSES, OverrideKind, SessionStatus
from app.models import ClassSession, Override, Section, Semester, SessionSection
from app.services.availability import date_override
from app.services.availability_rules import Block, BlockKind, WeeklySession, resolve_day, to_minutes
from app.services.semesters import calendar_rules

DAYS_SHOWN = 7


@dataclass(frozen=True)
class RoutineClass:
    room_id: int
    block: Block
    room_closed: bool


@dataclass(frozen=True)
class RoutineDay:
    on_date: date
    closed_reason: str | None
    classes: tuple[RoutineClass, ...]


def sections_with_counts(db: Session, semester_id: int) -> list[tuple[Section, int]]:
    """Expected sections and all others with a published class. Those without classes are in the
    list too: it is how a student learns that nobody has uploaded their routine."""
    classes = func.count(ClassSession.id)
    rows = db.execute(
        select(Section, classes)
        .outerjoin(SessionSection, SessionSection.section_id == Section.id)
        .outerjoin(
            ClassSession,
            and_(ClassSession.id == SessionSection.session_id, ClassSession.status.in_(ACTIVE_SESSION_STATUSES)),
        )
        .where(Section.semester_id == semester_id)
        .group_by(Section.id)
        .having(or_(Section.is_expected, classes > 0))
        .order_by(Section.department, Section.batch, Section.label)
    )
    return [(section, count) for section, count in rows]


def _weekly(sessions: list[ClassSession]) -> dict[int, list[WeeklySession]]:
    by_room: dict[int, list[WeeklySession]] = defaultdict(list)
    for s in sessions:
        by_room[s.room_id].append(
            WeeklySession(
                id=s.id,
                weekday=s.weekday,
                start=to_minutes(s.start_time),
                end=to_minutes(s.end_time),
                course_code=s.course_code,
                teacher=s.teacher,
                disputed=s.status == SessionStatus.DISPUTED,
            )
        )
    return by_room


def _overrides(db: Session, sessions: list[ClassSession], first: date) -> list[Override]:
    """What touches the section that week. A makeup class is found by its course: the room is
    new, and moderators rarely link it to the weekly class."""
    return list(
        db.scalars(
            select(Override).where(
                Override.on_date >= first,
                Override.on_date < first + timedelta(days=DAYS_SHOWN),
                or_(
                    Override.session_id.in_([s.id for s in sessions]),
                    and_(Override.kind == OverrideKind.CLOSURE, Override.room_id.in_({s.room_id for s in sessions})),
                    and_(Override.kind == OverrideKind.MAKEUP, Override.course_code.in_({s.course_code for s in sessions})),
                ),
            )
        )
    )


def _day(day: date, weekly: dict[int, list[WeeklySession]], overrides: list[Override]) -> tuple[RoutineClass, ...]:
    todays = [o for o in overrides if o.on_date == day]
    classes = []
    for room_id in {*weekly, *(o.room_id for o in todays)}:
        blocks = resolve_day(day, weekly.get(room_id, []), [date_override(o) for o in todays if o.room_id == room_id])
        closures = [b for b in blocks if b.kind == BlockKind.CLOSURE]
        classes += [
            RoutineClass(room_id, b, any(c.start < b.end and b.start < c.end for c in closures))
            for b in blocks
            if b.kind in (BlockKind.CLASS, BlockKind.MAKEUP)
        ]
    return tuple(sorted(classes, key=lambda c: (c.block.start, c.block.end, c.room_id)))


def section_week(db: Session, section: Section, semester: Semester, first: date) -> list[RoutineDay]:
    sessions = list(
        db.scalars(
            select(ClassSession)
            .join(SessionSection, SessionSection.session_id == ClassSession.id)
            .where(SessionSection.section_id == section.id, ClassSession.status.in_(ACTIVE_SESSION_STATUSES))
        )
    )
    rules = calendar_rules(semester)
    weekly = _weekly(sessions)
    overrides = _overrides(db, sessions, first)
    week = []
    for day in (first + timedelta(days=n) for n in range(DAYS_SHOWN)):
        if not rules.covers(day):
            week.append(RoutineDay(day, "Outside the semester dates", ()))
        else:
            week.append(RoutineDay(day, rules.closed_reason(day), _day(day, weekly, overrides)))
    return week
