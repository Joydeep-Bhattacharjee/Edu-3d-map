"""My routine (PRD P1): the sections of the running semester, and one section's week. Public,
like the map: the classes are the ones every room panel shows."""

from __future__ import annotations

from datetime import date
from typing import Annotated

from fastapi import APIRouter, Query
from sqlalchemy import select

from app.deps import DbDep, OptionalUserDep, SettingsDep, is_staff
from app.domain import SemesterStatus
from app.errors import not_found
from app.models import Campus, Section, Semester
from app.routers.public import block_out
from app.schemas import RoutineClassOut, RoutineDayOut, RoutineOut, SectionListOut, SectionListed, SectionOut, SemesterRef
from app.services.availability import today
from app.services.section_routine import section_week, sections_with_counts
from app.services.semesters import active_semester

router = APIRouter(prefix="/sections", tags=["public"])


@router.get("", response_model=SectionListOut)
def list_sections(
    db: DbDep,
    settings: SettingsDep,
    campus: Annotated[str, Query(max_length=32)],
    on_date: Annotated[date | None, Query(alias="date")] = None,
) -> SectionListOut:
    calendar = db.scalar(select(Campus.calendar).where(Campus.slug == campus.lower()))
    if calendar is None:
        raise not_found("Campus")
    semester = active_semester(db, calendar, on_date or today(settings))
    if semester is None:
        return SectionListOut(semester=None, sections=[])
    return SectionListOut(
        semester=SemesterRef.model_validate(semester),
        sections=[
            SectionListed(id=s.id, department=s.department, batch=s.batch, label=s.label, classes=count)
            for s, count in sections_with_counts(db, semester.id)
        ],
    )


@router.get("/{section_id}/routine", response_model=RoutineOut)
def section_routine(
    section_id: int,
    db: DbDep,
    settings: SettingsDep,
    user: OptionalUserDep,
    first: Annotated[date | None, Query(alias="from")] = None,
) -> RoutineOut:
    section = db.get(Section, section_id)
    semester = db.get(Semester, section.semester_id) if section else None
    # Drafts are not public yet, and an archived routine must never pass for this week's.
    if section is None or semester is None or (semester.status != SemesterStatus.ACTIVE and not is_staff(user)):
        raise not_found("Section")
    days = section_week(db, section, semester, first or today(settings))
    return RoutineOut(
        section=SectionOut.model_validate(section),
        semester=SemesterRef.model_validate(semester),
        days=[
            RoutineDayOut(
                on_date=d.on_date,
                closed_reason=d.closed_reason,
                classes=[
                    RoutineClassOut(
                        **block_out(c.block, settings.show_teacher_names).model_dump(),
                        room_id=c.room_id,
                        room_closed=c.room_closed,
                    )
                    for c in d.classes
                ],
            )
            for d in days
        ],
    )
