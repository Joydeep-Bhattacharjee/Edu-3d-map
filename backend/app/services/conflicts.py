"""Open conflicts (PRD F3): approved rows held back because another class has the room.

A conflict is only as good as its cause. Whenever published classes change, the open ones are
tried again: a row whose slot has become free is published, and a class nobody contests any
more is no longer disputed.
"""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session, contains_eager

from app.domain import RowIssue, SessionSource, SessionStatus
from app.errors import AppError
from app.models import ClassSession, ParsedRow, Upload, User
from app.services import audit
from app.services.publishing import (
    CandidateRow,
    OutcomeKind,
    apply_row,
    candidate_from_fields,
    hold_publishing,
    overlapping_sessions,
)


def _candidate(row: ParsedRow) -> CandidateRow:
    section_id = row.upload.section_id
    return candidate_from_fields(row.mapped_fields, (section_id,) if section_id else ())


def open_conflicts(
    db: Session, *, semester_id: int | None = None, section_id: int | None = None
) -> list[ParsedRow]:
    query = (
        select(ParsedRow)
        .join(ParsedRow.upload)
        .where(ParsedRow.issue == RowIssue.CONFLICT)
        .options(contains_eager(ParsedRow.upload).selectinload(Upload.section))
        .order_by(ParsedRow.id)
    )
    if semester_id is not None:
        query = query.where(Upload.semester_id == semester_id)
    if section_id is not None:
        query = query.where(Upload.section_id == section_id)
    return list(db.scalars(query))


def classes_in_the_way(db: Session, row: ParsedRow) -> list[ClassSession]:
    return overlapping_sessions(db, row.upload.semester_id, _candidate(row))


def supersede_conflicts(db: Session, semester_id: int, section_id: int) -> int:
    """The section hands in a newer routine: rows of its older ones are no longer wanted."""
    rows = open_conflicts(db, semester_id=semester_id, section_id=section_id)
    for row in rows:
        row.issue = RowIssue.SUPERSEDED
    db.flush()
    return len(rows)


def settle_conflicts(db: Session, semester_id: int) -> int:
    """Try every open conflict again and mark exactly the contested classes as disputed.
    Returns how many conflicts are gone."""
    disputed = db.scalars(
        select(ClassSession).where(
            ClassSession.semester_id == semester_id, ClassSession.status == SessionStatus.DISPUTED
        )
    ).all()
    for session in disputed:
        session.status = SessionStatus.PUBLISHED
    settled = 0
    for row in open_conflicts(db, semester_id=semester_id):
        outcome = apply_row(db, semester_id, _candidate(row), SessionSource.UPLOAD)
        row.session_id = outcome.session.id
        if outcome.kind != OutcomeKind.CONFLICT:
            row.issue = None
            settled += 1
    db.flush()
    return settled


def resolve_conflict(db: Session, row: ParsedRow, *, use_new: bool, actor: User) -> None:
    hold_publishing(db, row.upload.semester_id)
    if row.issue != RowIssue.CONFLICT:
        raise AppError(409, "not_a_conflict", "This row has no open conflict")
    semester_id = row.upload.semester_id

    if not use_new:
        row.issue = RowIssue.CONFLICT_REJECTED
        db.flush()
        settle_conflicts(db, semester_id)
        audit.record(db, actor, "conflict.keep_existing", f"parsed_row:{row.id}")
        return

    replaced = classes_in_the_way(db, row)
    if any(s.source == SessionSource.MASTER for s in replaced):
        raise AppError(
            409,
            "official_class",
            "This slot comes from the official routine. Change the master routine, "
            "or add a room change for specific dates.",
        )
    for session in replaced:
        session.status = SessionStatus.RETIRED
    row.issue = None
    db.flush()
    outcome = apply_row(db, semester_id, _candidate(row), SessionSource.UPLOAD)
    row.session_id = outcome.session.id
    settle_conflicts(db, semester_id)
    audit.record(
        db,
        actor,
        "conflict.use_new",
        f"parsed_row:{row.id}",
        {"retired_sessions": [s.id for s in replaced], "session": outcome.session.id},
    )
