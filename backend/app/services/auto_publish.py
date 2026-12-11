"""Auto-publish (PRD F3): an upload that repeats a section's published routine needs no moderator.

It may only confirm. The rows must be exactly the classes already published for the claimed
section, so an upload can never add a section to a class. Otherwise a student could copy the
public routine under every unpublished section, push coverage to 100% and turn "probably
free" into "free" with nobody checking (PRD section 4).
"""

from __future__ import annotations

from collections.abc import Sequence

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.domain import ACTIVE_SESSION_STATUSES, BLOCKING_ROW_ISSUES, SessionStatus, UploadStatus
from app.models import ClassSession, Section, SessionSection, Upload
from app.services.publishing import CandidateRow, candidate_from_fields, is_same_class


def _candidates(upload: Upload) -> list[CandidateRow]:
    return [candidate_from_fields(r.mapped_fields, ()) for r in upload.rows if r.issue not in BLOCKING_ROW_ISSUES]


def _published_matches(
    db: Session, semester_id: int, candidates: Sequence[CandidateRow]
) -> list[ClassSession | None]:
    """The published class each row repeats, or None. One query for the whole routine."""
    sessions = db.scalars(
        select(ClassSession).where(
            ClassSession.semester_id == semester_id,
            ClassSession.room_id.in_({c.room_id for c in candidates}),
            ClassSession.status == SessionStatus.PUBLISHED,
        )
    ).all()
    return [next((s for s in sessions if is_same_class(s, c)), None) for c in candidates]


def _section_class_ids(db: Session, semester_id: int, section_id: int) -> set[int]:
    return set(
        db.scalars(
            select(ClassSession.id)
            .join(SessionSection, SessionSection.session_id == ClassSession.id)
            .where(
                SessionSection.section_id == section_id,
                ClassSession.semester_id == semester_id,
                ClassSession.status.in_(ACTIVE_SESSION_STATUSES),
            )
        )
    )


def confirm_unchanged_routine(db: Session, upload: Upload) -> list[int]:
    """Confirm the section's classes if the upload repeats all of them and nothing else.

    Returns the confirmed class ids, or an empty list when a moderator has to look.
    """
    if upload.section_id is None:
        return []
    matches = _published_matches(db, upload.semester_id, _candidates(upload))
    sessions = {s.id: s for s in matches if s is not None}
    if None in matches or set(sessions) != _section_class_ids(db, upload.semester_id, upload.section_id):
        return []
    for session in sessions.values():
        session.confirmations += 1
    for row, match in zip(upload.rows, matches, strict=True):
        row.session_id = match.id if match else None
    return sorted(sessions)


def copied_from(db: Session, upload: Upload) -> list[Section]:
    """For the moderator: the sections this routine was taken from, if every row is already
    published and none of it for the claimed section. Two sections can share every class, but
    it is also what a copied routine looks like."""
    candidates = _candidates(upload)
    if upload.status != UploadStatus.SUBMITTED or not candidates:
        return []
    matches = _published_matches(db, upload.semester_id, candidates)
    if None in matches:
        return []
    linked = db.scalars(
        select(Section)
        .join(SessionSection, SessionSection.section_id == Section.id)
        .where(SessionSection.session_id.in_({s.id for s in matches if s is not None}))
        .distinct()
        .order_by(Section.department, Section.batch, Section.label)
    ).all()
    return [] if any(s.id == upload.section_id for s in linked) else list(linked)
