"""Auto-publish may confirm a section's routine, never extend it (PRD F3 and section 4).

Coverage decides when an empty room is called "free". If copying another section's classes
could publish a section, any student could turn a building green without a moderator.
"""

from __future__ import annotations

from datetime import time

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.domain import SessionSource, SessionStatus
from app.models import AuditLog, ClassSession, SessionSection
from app.services.publishing import CandidateRow, apply_row
from tests.conftest import ADMIN, MODERATOR, OTHER_STUDENT, World, login
from tests.test_api import API, availability, room_state

FIRST = {"weekday": 6, "start": "08:30", "end": "10:00", "course_code": "CSE 101", "room_text": "101"}
SECOND = {"weekday": 0, "start": "10:00", "end": "11:30", "course_code": "CSE 102", "room_text": "102"}


def publish_for(db: Session, world: World, section: str) -> list[int]:
    slots = [("101", 6, time(8, 30), time(10), "CSE101"), ("102", 0, time(10), time(11, 30), "CSE102")]
    ids = [
        apply_row(
            db,
            world.semester_id,
            CandidateRow(world.rooms[room], day, start, end, course, None, (world.sections[section],)),
            SessionSource.UPLOAD,
        ).session.id
        for room, day, start, end, course in slots
    ]
    db.commit()
    return ids


def submit(client: TestClient, section: str, rows: list[dict]) -> dict:
    student = login(client, OTHER_STUDENT)
    upload = client.post(
        f"{API}/uploads/manual", headers=student, json={"department": "CSE", "batch": "55", "section_label": section}
    ).json()
    response = client.patch(
        f"{API}/uploads/{upload['id']}/rows", headers=student, json={"rows": rows, "submit": True}
    )
    assert response.status_code == 200, response.text
    return response.json()


def test_the_same_routine_again_confirms_it(client: TestClient, world: World, db: Session) -> None:
    ids = publish_for(db, world, "A")
    links = set(db.execute(select(SessionSection.session_id, SessionSection.section_id)).tuples())

    result = submit(client, "A", [SECOND, {**FIRST, "teacher": "Somebody"}])

    assert result["status"] == "auto_published"
    db.expire_all()
    sessions = db.scalars(select(ClassSession).order_by(ClassSession.id)).all()
    assert [(s.id, s.confirmations, s.status) for s in sessions] == [(i, 2, SessionStatus.PUBLISHED) for i in ids]
    assert [s.teacher for s in sessions] == [None, None]  # unreviewed text is never published
    assert set(db.execute(select(SessionSection.session_id, SessionSection.section_id)).tuples()) == links
    entry = db.scalars(select(AuditLog).where(AuditLog.action == "upload.auto_publish")).one()
    assert entry.detail == {"section": world.sections["A"], "sessions": ids}


def test_another_sections_classes_need_a_moderator(client: TestClient, world: World, db: Session) -> None:
    publish_for(db, world, "A")
    assert submit(client, "B", [FIRST, SECOND])["status"] == "submitted"
    body = availability(client)
    assert body["coverage"][0]["published"] == 1
    assert room_state(body, world.rooms["102"])["state"] == "probably_free"


def test_part_of_the_routine_needs_a_moderator(client: TestClient, world: World, db: Session) -> None:
    publish_for(db, world, "A")
    assert submit(client, "A", [FIRST])["status"] == "submitted"


def test_an_extra_class_needs_a_moderator(client: TestClient, world: World, db: Session) -> None:
    publish_for(db, world, "A")
    extra = {**FIRST, "weekday": 1, "course_code": "CSE103"}
    assert submit(client, "A", [FIRST, SECOND, extra])["status"] == "submitted"


def test_a_disputed_class_needs_a_moderator(client: TestClient, world: World, db: Session) -> None:
    ids = publish_for(db, world, "A")
    disputed = db.get(ClassSession, ids[0])
    assert disputed is not None
    disputed.status = SessionStatus.DISPUTED
    db.commit()
    assert submit(client, "A", [FIRST, SECOND])["status"] == "submitted"


def test_a_repeated_row_counts_once(client: TestClient, world: World, db: Session) -> None:
    ids = publish_for(db, world, "A")
    assert submit(client, "A", [FIRST, FIRST, SECOND])["status"] == "auto_published"
    db.expire_all()
    assert [s.confirmations for s in db.scalars(select(ClassSession).order_by(ClassSession.id))] == [2] * len(ids)


# ------------------------------------------------------------------ what the moderator is told


def test_moderator_is_warned_about_a_copied_routine(client: TestClient, world: World, db: Session) -> None:
    publish_for(db, world, "A")
    upload = submit(client, "B", [FIRST, SECOND])
    assert upload["copied_from"] == []  # the uploader does not see the check
    seen = client.get(f"{API}/uploads/{upload['id']}", headers=login(client, MODERATOR)).json()
    assert [(s["department"], s["batch"], s["label"]) for s in seen["copied_from"]] == [("CSE", "55", "A")]


def test_no_warning_for_a_routine_with_its_own_classes(client: TestClient, world: World, db: Session) -> None:
    publish_for(db, world, "A")
    own = {**FIRST, "weekday": 2, "course_code": "CSE150"}
    upload = submit(client, "B", [FIRST, own])
    assert client.get(f"{API}/uploads/{upload['id']}", headers=login(client, ADMIN)).json()["copied_from"] == []
