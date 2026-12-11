"""Load routine data from the database and evaluate room states (PRD F2).

Every open map asks for this once a minute, so the campus-wide queries read plain columns:
building ORM objects for each class and room took most of the request.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime
from typing import NamedTuple
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.config import Settings
from app.domain import ACTIVE_SESSION_STATUSES, OverrideKind, SessionStatus
from app.models import Building, Campus, ClassSession, Override, Room, Semester
from app.services.availability_rules import (
    Block,
    CalendarRules,
    DateOverride,
    RoomStatus,
    WeeklySession,
    evaluate,
    resolve_day,
    to_minutes,
)
from app.services.coverage import (
    Coverage,
    CoverageRules,
    buildings_with_classes,
    coverage_by_building,
    is_confident,
    section_coverage,
)
from app.services.semesters import calendar_rules


def localize(at: datetime | None, tz: ZoneInfo) -> datetime:
    """Now, or the given moment, in campus local time. Naive input is read as local time."""
    if at is None:
        return datetime.now(tz)
    if at.tzinfo is None:
        return at.replace(tzinfo=tz)
    return at.astimezone(tz)


def today(settings: Settings) -> date:
    """The date on campus, which is not the server's date for six hours a day."""
    return localize(None, ZoneInfo(settings.timezone)).date()


class CampusRoom(NamedTuple):
    id: int
    mesh_name: str
    building_id: int


@dataclass(frozen=True)
class RoomResult:
    room: CampusRoom
    status: RoomStatus


@dataclass(frozen=True)
class CampusAvailability:
    at: datetime
    semester: Semester | None
    results: list[RoomResult]
    coverage: dict[int, Coverage]
    confident: dict[int, bool]


@dataclass(frozen=True)
class RoomDay:
    rules: CalendarRules | None
    blocks: list[Block]
    closed_reason: str | None


def campus_rooms(db: Session, campus_id: int) -> list[CampusRoom]:
    rows = db.execute(
        select(Room.id, Room.mesh_name, Room.building_id)
        .join(Building, Building.id == Room.building_id)
        .where(Building.campus_id == campus_id)
        .order_by(Building.code, Room.code)
    )
    return [CampusRoom(*row) for row in rows]


def campus_buildings(db: Session, campus_id: int) -> list[Building]:
    """Buildings with their departments in one query: coverage reads every building's."""
    return list(
        db.scalars(
            select(Building).where(Building.campus_id == campus_id).options(selectinload(Building.departments))
        )
    )


def _weekly_by_room(
    db: Session, semester_id: int, room_ids: Sequence[int], weekday: int
) -> dict[int, list[WeeklySession]]:
    by_room: dict[int, list[WeeklySession]] = defaultdict(list)
    if not room_ids:
        return by_room
    rows = db.execute(
        select(
            ClassSession.room_id,
            ClassSession.id,
            ClassSession.start_time,
            ClassSession.end_time,
            ClassSession.course_code,
            ClassSession.teacher,
            ClassSession.status,
        ).where(
            ClassSession.semester_id == semester_id,
            ClassSession.room_id.in_(room_ids),
            ClassSession.weekday == weekday,
            ClassSession.status.in_(ACTIVE_SESSION_STATUSES),
        )
    )
    for room_id, session_id, start, end, course_code, teacher, status in rows:
        by_room[room_id].append(
            WeeklySession(
                id=session_id,
                weekday=weekday,
                start=to_minutes(start),
                end=to_minutes(end),
                course_code=course_code,
                teacher=teacher,
                disputed=status == SessionStatus.DISPUTED,
            )
        )
    return by_room


def date_override(o: Override) -> DateOverride:
    return DateOverride(
        id=o.id,
        on_date=o.on_date,
        kind=OverrideKind(o.kind),
        start=to_minutes(o.start_time) if o.start_time else None,
        end=to_minutes(o.end_time) if o.end_time else None,
        session_id=o.session_id,
        course_code=o.course_code,
        note=o.note,
    )


def _overrides_by_room(
    db: Session, room_ids: Sequence[int], day: date
) -> dict[int, list[DateOverride]]:
    by_room: dict[int, list[DateOverride]] = defaultdict(list)
    if not room_ids:
        return by_room
    rows = db.scalars(
        select(Override).where(Override.on_date == day, Override.room_id.in_(room_ids))
    )
    for o in rows:
        by_room[o.room_id].append(date_override(o))
    return by_room


def campus_availability(
    db: Session,
    campus: Campus,
    at_local: datetime,
    semester: Semester | None,
    coverage_rules: CoverageRules,
) -> CampusAvailability:
    rooms = campus_rooms(db, campus.id)
    day = at_local.date()
    minute = at_local.hour * 60 + at_local.minute

    if semester is None:
        unknown = [
            RoomResult(r, evaluate(day=day, minute=minute, rules=None, has_data=False, confident=False, blocks=[]))
            for r in rooms
        ]
        return CampusAvailability(at_local, None, unknown, {}, {})

    rules = calendar_rules(semester)
    room_ids = [r.id for r in rooms]
    weekly = _weekly_by_room(db, semester.id, room_ids, day.weekday())
    overrides = _overrides_by_room(db, room_ids, day)
    buildings = campus_buildings(db, campus.id)
    with_classes = buildings_with_classes(db, semester.id, [b.id for b in buildings])
    sections = section_coverage(db, semester.id, coverage_rules.min_section_classes)
    coverage = coverage_by_building(db, semester.id, buildings, sections)
    confident = {
        b.id: is_confident(b.id in with_classes, coverage[b.id], coverage_rules.threshold) for b in buildings
    }

    results = [
        RoomResult(
            room,
            evaluate(
                day=day,
                minute=minute,
                rules=rules,
                has_data=room.building_id in with_classes,
                confident=confident.get(room.building_id, False),
                blocks=resolve_day(day, weekly[room.id], overrides[room.id]),
            ),
        )
        for room in rooms
    ]
    return CampusAvailability(at_local, semester, results, coverage, confident)


def room_day(db: Session, room: Room, day: date, semester: Semester | None) -> RoomDay:
    """Timeline for one room on one date, cancelled classes included and flagged."""
    if semester is None:
        return RoomDay(None, [], "No active semester for this date")
    rules = calendar_rules(semester)
    if not rules.covers(day):
        return RoomDay(rules, [], "Outside the semester dates")
    weekly = _weekly_by_room(db, semester.id, [room.id], day.weekday())
    overrides = _overrides_by_room(db, [room.id], day)
    blocks = resolve_day(day, weekly[room.id], overrides[room.id])
    return RoomDay(rules, blocks, rules.closed_reason(day))
