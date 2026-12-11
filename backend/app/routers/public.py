"""Public read endpoints: campus tree, semesters, availability and room timelines."""

from __future__ import annotations

from collections import Counter
from datetime import date, datetime
from typing import Annotated
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Query
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.deps import DbDep, OptionalUserDep, SettingsDep, is_staff
from app.domain import RoomState, SemesterStatus
from app.errors import not_found
from app.models import Building, Campus, Floor, Room, Semester
from app.schemas import (
    AvailabilityOut,
    BlockOut,
    CampusOut,
    CoverageOut,
    RoomStatusOut,
    ScheduleOut,
    SemesterOut,
    SemesterRef,
)
from app.services.availability import campus_availability, localize, room_day, today
from app.services.availability_rules import Block, format_minutes
from app.services.coverage import CoverageRules
from app.services.semesters import semester_for_view

router = APIRouter(tags=["public"])


def block_out(block: Block, show_teacher: bool) -> BlockOut:
    return BlockOut(
        start=format_minutes(block.start),
        end=format_minutes(block.end),  # whole-day closures end at "24:00"
        kind=block.kind.value,
        course_code=block.course_code,
        teacher=block.teacher if show_teacher else None,
        session_id=block.session_id,
        override_id=block.override_id,
        disputed=block.disputed,
        cancelled=block.cancelled,
        note=block.note,
    )


@router.get("/campuses", response_model=list[CampusOut])
def list_campuses(db: DbDep) -> list[Campus]:
    return list(
        db.scalars(
            select(Campus)
            .options(
                selectinload(Campus.buildings).selectinload(Building.floors).selectinload(Floor.rooms),
                selectinload(Campus.buildings).selectinload(Building.departments),
            )
            .order_by(Campus.id)
        )
    )


@router.get("/semesters", response_model=list[SemesterOut])
def list_semesters(db: DbDep, user: OptionalUserDep) -> list[Semester]:
    query = select(Semester).options(selectinload(Semester.holidays)).order_by(Semester.starts_on.desc())
    if not is_staff(user):
        query = query.where(Semester.status != SemesterStatus.DRAFT)
    return list(db.scalars(query))


@router.get("/availability", response_model=AvailabilityOut)
def availability(
    db: DbDep,
    settings: SettingsDep,
    user: OptionalUserDep,
    campus: Annotated[str, Query(max_length=32)],
    at: datetime | None = None,
    semester: int | None = None,
) -> AvailabilityOut:
    campus_row = db.scalars(select(Campus).where(Campus.slug == campus.lower())).first()
    if campus_row is None:
        raise not_found("Campus")
    at_local = localize(at, ZoneInfo(settings.timezone))
    semester_row = semester_for_view(
        db, campus_row.calendar, at_local.date(), semester, include_drafts=is_staff(user), today=today(settings)
    )
    result = campus_availability(db, campus_row, at_local, semester_row, CoverageRules.from_settings(settings))

    rooms = [
        RoomStatusOut(
            room_id=r.room.id,
            mesh_name=r.room.mesh_name,
            state=r.status.state,
            until=format_minutes(r.status.until) if r.status.until is not None else None,
            current=block_out(r.status.current, settings.show_teacher_names) if r.status.current else None,
            next=block_out(r.status.next, settings.show_teacher_names) if r.status.next else None,
            disputed=r.status.disputed,
            reason=r.status.reason,
        )
        for r in result.results
    ]
    tally = Counter(room.state.value for room in rooms)
    counts = {state.value: tally.get(state.value, 0) for state in RoomState}
    coverage = [
        CoverageOut(
            building_id=building_id,
            published=cov.published,
            expected=cov.expected,
            ratio=cov.ratio,
            confident=result.confident.get(building_id, False),
        )
        for building_id, cov in result.coverage.items()
    ]
    return AvailabilityOut(
        campus=campus_row.slug,
        at=at_local,
        semester=SemesterRef.model_validate(semester_row) if semester_row else None,
        rooms=rooms,
        counts=counts,
        coverage=coverage,
    )


@router.get("/rooms/{room_id}/schedule", response_model=ScheduleOut)
def room_schedule(
    room_id: int,
    db: DbDep,
    settings: SettingsDep,
    user: OptionalUserDep,
    on_date: Annotated[date | None, Query(alias="date")] = None,
    semester: int | None = None,
) -> ScheduleOut:
    room = db.get(Room, room_id)
    if room is None:
        raise not_found("Room")
    day = on_date or today(settings)
    semester_row = semester_for_view(
        db, room.building.campus.calendar, day, semester, include_drafts=is_staff(user), today=today(settings)
    )
    timeline = room_day(db, room, day, semester_row)
    rules = timeline.rules
    return ScheduleOut(
        room_id=room.id,
        on_date=day,
        semester=SemesterRef.model_validate(semester_row) if semester_row else None,
        closed_reason=timeline.closed_reason,
        opens_at=format_minutes(rules.opens_at) if rules else None,
        closes_at=format_minutes(rules.closes_at) if rules else None,
        blocks=[block_out(b, settings.show_teacher_names) for b in timeline.blocks],
    )
