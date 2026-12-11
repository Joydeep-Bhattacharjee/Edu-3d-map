"""Moderator tools (PRD F5): conflicts, reports, cancellations and makeup classes."""

from __future__ import annotations

from datetime import date
from typing import Annotated

from fastapi import APIRouter, Query, Response
from sqlalchemy import select

from app.deps import DbDep, ModeratorDep
from app.domain import ACTIVE_SESSION_STATUSES, OverrideKind, ReportStatus
from app.errors import AppError, not_found
from app.models import ClassSession, Override, ParsedRow, Report, Room
from app.schemas import (
    ConflictOut,
    ConflictResolveIn,
    OverrideIn,
    OverrideOut,
    ParsedRowOut,
    ReportOut,
    ReportPatch,
    SectionOut,
    SessionOut,
)
from app.services import audit
from app.services.conflicts import classes_in_the_way, open_conflicts, resolve_conflict
from app.services.overrides import ensure_shown_on_map

router = APIRouter(prefix="/moderation", tags=["moderation"])


@router.get("/conflicts", response_model=list[ConflictOut])
def list_conflicts(db: DbDep, _moderator: ModeratorDep) -> list[ConflictOut]:
    return [
        ConflictOut(
            row=ParsedRowOut.model_validate(row),
            upload_id=row.upload_id,
            section=SectionOut.model_validate(row.upload.section) if row.upload.section else None,
            existing=[SessionOut.model_validate(s) for s in classes_in_the_way(db, row)],
        )
        for row in open_conflicts(db)
    ]


@router.post("/conflicts/{row_id}", status_code=204)
def decide_conflict(row_id: int, body: ConflictResolveIn, db: DbDep, moderator: ModeratorDep) -> Response:
    row = db.get(ParsedRow, row_id)
    if row is None:
        raise not_found("Conflict")
    resolve_conflict(db, row, use_new=body.action == "use_new", actor=moderator)
    db.commit()
    return Response(status_code=204)


@router.get("/reports", response_model=list[ReportOut])
def list_reports(
    db: DbDep,
    _moderator: ModeratorDep,
    status: ReportStatus | None = ReportStatus.OPEN,
) -> list[Report]:
    query = select(Report).order_by(Report.created_at.desc()).limit(200)
    if status:
        query = query.where(Report.status == status)
    return list(db.scalars(query))


@router.patch("/reports/{report_id}", response_model=ReportOut)
def update_report(report_id: int, body: ReportPatch, db: DbDep, moderator: ModeratorDep) -> Report:
    report = db.get(Report, report_id)
    if report is None:
        raise not_found("Report")
    report.status = body.status
    audit.record(db, moderator, f"report.{body.status}", f"report:{report.id}")
    db.commit()
    return report


@router.get("/overrides", response_model=list[OverrideOut])
def list_overrides(
    db: DbDep,
    _moderator: ModeratorDep,
    from_date: Annotated[date | None, Query()] = None,
    room_id: int | None = None,
) -> list[Override]:
    query = select(Override).order_by(Override.on_date, Override.start_time).limit(500)
    if from_date:
        query = query.where(Override.on_date >= from_date)
    if room_id:
        query = query.where(Override.room_id == room_id)
    return list(db.scalars(query))


@router.post("/overrides", response_model=OverrideOut, status_code=201)
def create_override(body: OverrideIn, db: DbDep, moderator: ModeratorDep) -> Override:
    room = db.get(Room, body.room_id)
    if room is None:
        raise not_found("Room")
    if body.kind in (OverrideKind.MAKEUP, OverrideKind.BOOKING) and body.start_time and body.end_time:
        ensure_shown_on_map(db, room.building.campus.calendar, body.on_date, body.start_time, body.end_time)
    if body.session_id is not None:
        session = db.get(ClassSession, body.session_id)
        if session is None or session.room_id != body.room_id:
            raise AppError(422, "invalid_session", "That class is not in this room")
        if session.status not in ACTIVE_SESSION_STATUSES:
            raise AppError(422, "invalid_session", "That class is no longer in the published routine")
        if body.kind == OverrideKind.CANCELLATION and session.weekday != body.on_date.weekday():
            raise AppError(422, "invalid_session", "That class does not meet on this date")
    override = Override(
        room_id=body.room_id,
        session_id=body.session_id,
        on_date=body.on_date,
        start_time=body.start_time,
        end_time=body.end_time,
        kind=body.kind,
        course_code=body.course_code,
        note=body.note,
        created_by=moderator.id,
    )
    db.add(override)
    db.flush()
    audit.record(db, moderator, f"override.{body.kind}", f"override:{override.id}", {"room_id": body.room_id, "date": body.on_date.isoformat()})
    db.commit()
    return override


@router.delete("/overrides/{override_id}", status_code=204)
def delete_override(override_id: int, db: DbDep, moderator: ModeratorDep) -> Response:
    override = db.get(Override, override_id)
    if override is None:
        raise not_found("Override")
    db.delete(override)
    audit.record(db, moderator, "override.delete", f"override:{override_id}")
    db.commit()
    return Response(status_code=204)
