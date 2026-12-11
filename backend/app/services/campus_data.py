"""Rules for changing campuses, buildings and rooms that routines already point at."""

from __future__ import annotations

import re
from collections.abc import Iterable

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.domain import ACTIVE_SESSION_STATUSES, RowIssue, UploadStatus
from app.errors import AppError
from app.models import (
    Building,
    BuildingDepartment,
    Campus,
    ClassSession,
    Floor,
    Override,
    ParsedRow,
    Report,
    Room,
    Semester,
    Upload,
)


def department_codes(values: Iterable[str]) -> list[str]:
    return sorted({" ".join(v.split()).upper() for v in values})


def mesh_key(*parts: str) -> str:
    """The stable name that links a room to its mesh in a 3D model, such as MAIN_B1_F3_R301."""
    return "_".join(re.sub(r"[^A-Z0-9]", "", p.upper()) for p in parts)


def ensure_calendar_unused(db: Session, campus: Campus) -> None:
    """Classes belong to a semester, and a semester to a calendar. Moving a campus to another
    calendar would hide the classes it already has."""
    in_use = db.scalar(
        select(ClassSession.id)
        .join(Room, Room.id == ClassSession.room_id)
        .join(Building, Building.id == Room.building_id)
        .join(Semester, Semester.id == ClassSession.semester_id)
        .where(
            Building.campus_id == campus.id,
            Semester.calendar == campus.calendar,
            ClassSession.status.in_(ACTIVE_SESSION_STATUSES),
        )
        .limit(1)
    )
    if in_use is not None:
        raise AppError(
            409, "calendar_in_use", "This campus already has classes in its calendar, so the calendar cannot change"
        )


def set_departments(building: Building, departments: Iterable[str]) -> None:
    wanted = department_codes(departments)
    current = {d.department: d for d in building.departments}
    building.departments = [current.get(code) or BuildingDepartment(department=code) for code in wanted]


def add_floors(building: Building, count: int) -> None:
    """Floors are only added: removing one would delete its rooms and their classes."""
    levels = {f.level for f in building.floors}
    if count <= max(levels, default=-1):
        raise AppError(409, "floors_in_use", "Floors can be added, not removed")
    building.floors.extend(Floor(level=level) for level in range(count) if level not in levels)


def ensure_room_unused(db: Session, room_id: int) -> None:
    waiting_row = (
        select(ParsedRow.id)
        .join(Upload, Upload.id == ParsedRow.upload_id)
        .where(
            ParsedRow.mapped_fields["room_id"].as_integer() == room_id,
            or_(
                Upload.status.in_((UploadStatus.PARSED, UploadStatus.SUBMITTED)),
                ParsedRow.issue == RowIssue.CONFLICT,
            ),
        )
    )
    uses = {
        "classes": select(ClassSession.id).where(ClassSession.room_id == room_id),
        "bookings or cancellations": select(Override.id).where(Override.room_id == room_id),
        "reports": select(Report.id).where(Report.room_id == room_id),
        "uploads in review": waiting_row,
    }
    for what, query in uses.items():
        if db.scalar(query.limit(1)) is not None:
            raise AppError(409, "room_in_use", f"This room has {what}. Rename it instead of deleting it.")
