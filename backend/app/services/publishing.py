"""Turn reviewed routine rows into class sessions (PRD F3, merge and conflict rules).

- Same room, day, time and course: one session. Sections merge, confirmations go up.
- Same room, overlapping time, different course: a conflict. The existing session
  stays (status "disputed") until a moderator decides (conflicts.py).
- A newer upload for a section replaces that section's old upload rows. Sessions
  shared with other sections keep those sections.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from datetime import time
from enum import StrEnum
from typing import Any

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.domain import ACTIVE_SESSION_STATUSES, SessionSource, SessionStatus
from app.errors import AppError
from app.models import ClassSession, Semester, SessionSection


@dataclass(frozen=True)
class CandidateRow:
    room_id: int
    weekday: int
    start: time
    end: time
    course_code: str
    teacher: str | None
    section_ids: tuple[int, ...]


class OutcomeKind(StrEnum):
    CREATED = "created"
    MERGED = "merged"
    CONFLICT = "conflict"


@dataclass(frozen=True)
class RowOutcome:
    kind: OutcomeKind
    session: ClassSession


def parse_hhmm(value: Any) -> time | None:
    if not isinstance(value, str):
        return None
    try:
        hours, minutes = value.strip().split(":")
        return time(int(hours), int(minutes))
    except ValueError:
        return None


def candidate_from_fields(fields: Mapping[str, Any], section_ids: Iterable[int]) -> CandidateRow:
    start = parse_hhmm(fields.get("start"))
    end = parse_hhmm(fields.get("end"))
    room_id = fields.get("room_id")
    weekday = fields.get("weekday")
    course = fields.get("course_code")
    if start is None or end is None or room_id is None or weekday is None or not course:
        raise AppError(422, "row_incomplete", "This row is missing a day, time, course or room")
    return CandidateRow(
        room_id=int(room_id),
        weekday=int(weekday),
        start=start,
        end=end,
        course_code=str(course),
        teacher=fields.get("teacher") or None,
        section_ids=tuple(section_ids),
    )


def hold_publishing(db: Session, semester_id: int) -> None:
    """One change to a semester's published classes at a time, until the commit. Two moderators
    could otherwise both find a slot free. (SQLite ignores the lock: it has one writer anyway.)"""
    db.execute(select(Semester.id).where(Semester.id == semester_id).with_for_update(key_share=True))
    db.expire_all()  # what was read before the wait may have changed


def overlapping_sessions(db: Session, semester_id: int, row: CandidateRow) -> list[ClassSession]:
    return list(
        db.scalars(
            select(ClassSession)
            .where(
                ClassSession.semester_id == semester_id,
                ClassSession.room_id == row.room_id,
                ClassSession.weekday == row.weekday,
                ClassSession.status.in_(ACTIVE_SESSION_STATUSES),
                ClassSession.start_time < row.end,
                ClassSession.end_time > row.start,
            )
            .order_by(ClassSession.id)
        )
    )


def is_same_class(session: ClassSession, row: CandidateRow) -> bool:
    return (
        session.room_id == row.room_id
        and session.weekday == row.weekday
        and session.start_time == row.start
        and session.end_time == row.end
        and session.course_code == row.course_code
    )


def link_sections(db: Session, session: ClassSession, section_ids: Iterable[int]) -> None:
    existing = set(
        db.scalars(select(SessionSection.section_id).where(SessionSection.session_id == session.id))
    )
    for section_id in section_ids:
        if section_id not in existing:
            db.add(SessionSection(session_id=session.id, section_id=section_id))
            existing.add(section_id)


def confirm(db: Session, session: ClassSession, row: CandidateRow) -> None:
    link_sections(db, session, row.section_ids)
    session.confirmations += 1
    if row.teacher and not session.teacher:
        session.teacher = row.teacher


def apply_row(db: Session, semester_id: int, row: CandidateRow, source: str) -> RowOutcome:
    overlaps = overlapping_sessions(db, semester_id, row)
    same = next((s for s in overlaps if is_same_class(s, row)), None)
    if same is not None:
        confirm(db, same, row)
        return RowOutcome(OutcomeKind.MERGED, same)
    if overlaps:
        for session in overlaps:
            session.status = SessionStatus.DISPUTED
        return RowOutcome(OutcomeKind.CONFLICT, overlaps[0])

    session = publish_session(db, semester_id, row, source)
    link_sections(db, session, row.section_ids)
    return RowOutcome(OutcomeKind.CREATED, session)


def publish_session(db: Session, semester_id: int, row: CandidateRow, source: str) -> ClassSession:
    """A published session for this exact class, with no sections linked yet.

    A retired session for the same room, day, time and course is brought back rather
    than replaced: date overrides such as cancellations point at its id, so a re-import
    or a section's re-upload keeps them working.
    """
    session = db.scalars(
        select(ClassSession)
        .where(
            ClassSession.semester_id == semester_id,
            ClassSession.room_id == row.room_id,
            ClassSession.weekday == row.weekday,
            ClassSession.start_time == row.start,
            ClassSession.end_time == row.end,
            ClassSession.course_code == row.course_code,
            ClassSession.status == SessionStatus.RETIRED,
        )
        .order_by(ClassSession.id.desc())
    ).first()
    if session is None:
        session = ClassSession(
            semester_id=semester_id,
            room_id=row.room_id,
            weekday=row.weekday,
            start_time=row.start,
            end_time=row.end,
            course_code=row.course_code,
        )
        db.add(session)
    else:
        db.execute(delete(SessionSection).where(SessionSection.session_id == session.id))
    session.teacher = row.teacher
    session.status = SessionStatus.PUBLISHED
    session.confirmations = 1
    session.source = source
    db.flush()
    return session


def retire_section_sessions(
    db: Session, semester_id: int, section_id: int, source: str = SessionSource.UPLOAD
) -> int:
    """Unlink a section from its old sessions of one source; retire sessions left with no section."""
    sessions = db.scalars(
        select(ClassSession)
        .join(SessionSection, SessionSection.session_id == ClassSession.id)
        .where(
            SessionSection.section_id == section_id,
            ClassSession.semester_id == semester_id,
            ClassSession.source == source,
            ClassSession.status.in_(ACTIVE_SESSION_STATUSES),
        )
    ).all()
    retired = 0
    for session in sessions:
        db.execute(
            delete(SessionSection).where(
                SessionSection.session_id == session.id, SessionSection.section_id == section_id
            )
        )
        remaining = db.scalar(
            select(func.count()).select_from(SessionSection).where(SessionSection.session_id == session.id)
        )
        if not remaining:
            session.status = SessionStatus.RETIRED
            retired += 1
    return retired
