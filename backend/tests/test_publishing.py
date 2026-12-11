"""PRD F3 merge and conflict rules, at the service level."""

from __future__ import annotations

from datetime import time

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.domain import Role, RowIssue, SessionSource, SessionStatus
from app.models import ClassSession, ParsedRow, SessionSection, Upload, User
from app.services.conflicts import resolve_conflict
from app.services.publishing import CandidateRow, OutcomeKind, apply_row, retire_section_sessions
from app.services.room_resolver import RoomResolver
from tests.conftest import World


def row(world: World, section: str, course: str = "CSE101", start: time = time(8, 30),
        end: time = time(10), room: str = "101") -> CandidateRow:
    return CandidateRow(world.rooms[room], 6, start, end, course, None, (world.sections[section],))


def sections_of(db: Session, session_id: int) -> set[int]:
    return set(db.scalars(select(SessionSection.section_id).where(SessionSection.session_id == session_id)))


def test_new_row_creates_published_session(db: Session, world: World) -> None:
    outcome = apply_row(db, world.semester_id, row(world, "A"), SessionSource.UPLOAD)
    assert outcome.kind == OutcomeKind.CREATED
    assert outcome.session.status == SessionStatus.PUBLISHED


def test_same_class_merges_sections_and_counts_confirmations(db: Session, world: World) -> None:
    first = apply_row(db, world.semester_id, row(world, "A"), SessionSource.UPLOAD)
    second = apply_row(db, world.semester_id, row(world, "B"), SessionSource.UPLOAD)
    assert second.kind == OutcomeKind.MERGED
    assert second.session.id == first.session.id
    assert second.session.confirmations == 2
    assert sections_of(db, first.session.id) == {world.sections["A"], world.sections["B"]}


def test_overlapping_different_course_is_a_conflict(db: Session, world: World) -> None:
    existing = apply_row(db, world.semester_id, row(world, "A"), SessionSource.UPLOAD).session
    outcome = apply_row(db, world.semester_id, row(world, "B", course="CSE999", start=time(9)), SessionSource.UPLOAD)
    assert outcome.kind == OutcomeKind.CONFLICT
    assert outcome.session.id == existing.id
    assert existing.status == SessionStatus.DISPUTED
    assert db.scalar(select(ClassSession.id).where(ClassSession.course_code == "CSE999")) is None


def test_back_to_back_is_not_a_conflict(db: Session, world: World) -> None:
    apply_row(db, world.semester_id, row(world, "A"), SessionSource.UPLOAD)
    outcome = apply_row(db, world.semester_id, row(world, "B", "CSE200", time(10), time(11, 30)), SessionSource.UPLOAD)
    assert outcome.kind == OutcomeKind.CREATED


def test_retiring_a_section_keeps_shared_sessions(db: Session, world: World) -> None:
    shared = apply_row(db, world.semester_id, row(world, "A"), SessionSource.UPLOAD).session
    apply_row(db, world.semester_id, row(world, "B"), SessionSource.UPLOAD)
    only_a = apply_row(db, world.semester_id, row(world, "A", "CSE300", room="102"), SessionSource.UPLOAD).session

    retired = retire_section_sessions(db, world.semester_id, world.sections["A"])

    assert retired == 1
    assert only_a.status == SessionStatus.RETIRED
    assert shared.status == SessionStatus.PUBLISHED
    assert sections_of(db, shared.id) == {world.sections["B"]}


def _conflict_row(db: Session, world: World, session_id: int) -> ParsedRow:
    student = User(email="s@example.edu", role=Role.STUDENT)
    db.add(student)
    db.flush()
    upload = Upload(user_id=student.id, semester_id=world.semester_id, section_id=world.sections["B"], status="approved")
    parsed = ParsedRow(row_index=0, raw_text="", issue=RowIssue.CONFLICT, session_id=session_id, mapped_fields={
        "weekday": 6, "start": "09:00", "end": "10:30", "course_code": "CSE999", "room_id": world.rooms["101"],
    })
    upload.rows.append(parsed)
    db.add(upload)
    db.flush()
    return parsed


def test_keep_existing_releases_the_dispute(db: Session, world: World) -> None:
    existing = apply_row(db, world.semester_id, row(world, "A"), SessionSource.UPLOAD).session
    existing.status = SessionStatus.DISPUTED
    conflict = _conflict_row(db, world, existing.id)
    moderator = db.scalars(select(User).where(User.role == Role.MODERATOR)).one()

    resolve_conflict(db, conflict, use_new=False, actor=moderator)

    assert conflict.issue == RowIssue.CONFLICT_REJECTED
    assert existing.status == SessionStatus.PUBLISHED


def test_use_new_retires_existing_and_publishes_row(db: Session, world: World) -> None:
    existing = apply_row(db, world.semester_id, row(world, "A"), SessionSource.UPLOAD).session
    existing.status = SessionStatus.DISPUTED
    conflict = _conflict_row(db, world, existing.id)
    moderator = db.scalars(select(User).where(User.role == Role.MODERATOR)).one()

    resolve_conflict(db, conflict, use_new=True, actor=moderator)

    assert existing.status == SessionStatus.RETIRED
    assert conflict.issue is None
    created = db.get(ClassSession, conflict.session_id)
    assert created is not None and created.course_code == "CSE999"


def test_room_resolver_handles_ambiguity(db: Session, world: World) -> None:
    resolver = RoomResolver(db, [world.campus_id])
    assert resolver.resolve("R-101") == world.rooms["101"]
    assert resolver.resolve("AB1-102") == world.rooms["102"]
    assert resolver.resolve("999") is None
    assert resolver.resolve("") is None
