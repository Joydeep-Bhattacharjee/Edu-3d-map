"""A moderator's decision on a submitted routine (PRD F3). Approving replaces the section's
earlier routine, so the moderator sees first what would go."""

from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.domain import (
    ACTIVE_SESSION_STATUSES,
    BLOCKING_ROW_ISSUES,
    WEEKDAY_NAMES,
    RowIssue,
    SessionSource,
    UploadStatus,
)
from app.errors import AppError
from app.models import ClassSession, SessionSection, Upload, User, utcnow
from app.services import audit
from app.services.conflicts import open_conflicts, settle_conflicts, supersede_conflicts
from app.services.publishing import (
    CandidateRow,
    OutcomeKind,
    apply_row,
    candidate_from_fields,
    hold_publishing,
    is_same_class,
    retire_section_sessions,
)
from app.services.uploads import discard_source


@dataclass(frozen=True)
class RoutineChange:
    """What an approval does to the section's published routine."""

    current: int  # classes it has now, the official ones aside: an upload cannot replace those
    removed: tuple[ClassSession, ...]
    open_conflicts: int  # of its earlier uploads; approving closes them


def _candidates(upload: Upload) -> list[CandidateRow]:
    sections = (upload.section_id,) if upload.section_id else ()
    return [candidate_from_fields(r.mapped_fields, sections) for r in upload.rows if r.issue not in BLOCKING_ROW_ISSUES]


def routine_change(db: Session, upload: Upload) -> RoutineChange:
    if upload.section_id is None:
        return RoutineChange(0, (), 0)
    current = db.scalars(
        select(ClassSession)
        .join(SessionSection, SessionSection.session_id == ClassSession.id)
        .where(
            SessionSection.section_id == upload.section_id,
            ClassSession.semester_id == upload.semester_id,
            ClassSession.source == SessionSource.UPLOAD,
            ClassSession.status.in_(ACTIVE_SESSION_STATUSES),
        )
        .order_by(ClassSession.weekday, ClassSession.start_time, ClassSession.id)
    ).all()
    candidates = _candidates(upload)
    return RoutineChange(
        current=len(current),
        removed=tuple(s for s in current if not any(is_same_class(s, c) for c in candidates)),
        open_conflicts=len(open_conflicts(db, semester_id=upload.semester_id, section_id=upload.section_id)),
    )


def _ensure_seen(change: RoutineChange, seen_removals: int | None) -> None:
    """Half the routine gone is more often a PDF read badly than a new timetable, and it shows
    occupied rooms as free. The moderator has to have seen exactly that."""
    removed = len(change.removed)
    if removed and removed * 2 >= change.current and seen_removals != removed:
        raise AppError(
            409,
            "removes_classes",
            f"Approving removes {removed} of {change.current} published classes of this section. "
            "Check them in the upload, then approve again.",
        )


def _label(session: ClassSession) -> str:
    return f"{session.course_code} {WEEKDAY_NAMES[session.weekday]} {session.start_time:%H:%M}"


def approve_upload(
    db: Session, upload: Upload, actor: User, note: str | None, *, seen_removals: int | None = None
) -> dict[str, int]:
    hold_publishing(db, upload.semester_id)
    if upload.status != UploadStatus.SUBMITTED:
        raise AppError(409, "not_pending", "Only submitted uploads can be approved")
    if upload.user_id == actor.id:
        raise AppError(403, "own_upload", "Another moderator has to approve your own upload")

    change = routine_change(db, upload)
    _ensure_seen(change, seen_removals)
    superseded = 0
    if upload.section_id:
        superseded = supersede_conflicts(db, upload.semester_id, upload.section_id)
        retire_section_sessions(db, upload.semester_id, upload.section_id)

    counts = {kind.value: 0 for kind in OutcomeKind}
    publishable = [r for r in upload.rows if r.issue not in BLOCKING_ROW_ISSUES]
    for row, candidate in zip(publishable, _candidates(upload), strict=True):
        outcome = apply_row(db, upload.semester_id, candidate, SessionSource.UPLOAD)
        row.session_id = outcome.session.id
        row.issue = RowIssue.CONFLICT if outcome.kind == OutcomeKind.CONFLICT else None
        counts[outcome.kind.value] += 1
    settled = settle_conflicts(db, upload.semester_id)

    counts = {**counts, "removed": len(change.removed), "superseded": superseded, "settled": settled}
    _finish_review(upload, actor, UploadStatus.APPROVED, note)
    detail = {**counts, "removed": [_label(s) for s in change.removed]}
    audit.record(db, actor, "upload.approve", f"upload:{upload.id}", detail)
    return counts


def reject_upload(db: Session, upload: Upload, actor: User, note: str | None) -> None:
    if upload.status != UploadStatus.SUBMITTED:
        raise AppError(409, "not_pending", "Only submitted uploads can be rejected")
    _finish_review(upload, actor, UploadStatus.REJECTED, note)
    audit.record(db, actor, "upload.reject", f"upload:{upload.id}", {"note": note})


def _finish_review(upload: Upload, actor: User, status: str, note: str | None) -> None:
    upload.status = status
    upload.reviewed_by = actor.id
    upload.reviewed_at = utcnow()
    upload.review_note = note
    discard_source(upload)
