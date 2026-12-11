"""Approving a routine replaces the section's old one. The moderator sees what goes, conflicts
never outlive their cause, and a disputed room is never called free (PRD F3, section 4)."""

from __future__ import annotations

from typing import Any

from fastapi.testclient import TestClient
from httpx import Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import ClassSession
from tests.conftest import ADMIN, MODERATOR, OTHER_STUDENT, STUDENT, World, login
from tests.test_api import API, availability, room_state
from tests.test_data_trust import import_master

CSE101 = {"weekday": 6, "start": "08:30", "end": "10:00", "course_code": "CSE101", "room_text": "101"}
CSE102 = {"weekday": 6, "start": "11:00", "end": "12:00", "course_code": "CSE102", "room_text": "102"}
CLAIM = {"weekday": 6, "start": "09:30", "end": "11:00", "course_code": "CSE999", "room_text": "101"}


def sunday(clock: str) -> str:
    return f"2026-12-06T{clock}:00+06:00"


def submit(client: TestClient, who: str, section: str, rows: list[dict[str, Any]]) -> int:
    headers = login(client, who)
    created = client.post(
        f"{API}/uploads/manual", headers=headers, json={"department": "CSE", "batch": "55", "section_label": section}
    ).json()
    saved = client.patch(f"{API}/uploads/{created['id']}/rows", headers=headers, json={"rows": rows, "submit": True})
    assert saved.json()["status"] == "submitted", saved.text
    return created["id"]


def review(client: TestClient, upload_id: int, removes: int | None) -> Response:
    body = {"action": "approve", "removes": removes}
    return client.post(f"{API}/uploads/{upload_id}/review", headers=login(client, MODERATOR), json=body)


def approve(client: TestClient, upload_id: int) -> dict[str, int]:
    """As the staff screen does it: the moderator has seen which classes go."""
    change = client.get(f"{API}/uploads/{upload_id}", headers=login(client, MODERATOR)).json()["change"]
    response = review(client, upload_id, len(change["removed"]))
    assert response.status_code == 200, response.text
    return response.json()["counts"]


def publish(client: TestClient, who: str, section: str, rows: list[dict[str, Any]]) -> dict[str, int]:
    return approve(client, submit(client, who, section, rows))


def conflicts(client: TestClient) -> list[dict[str, Any]]:
    return client.get(f"{API}/moderation/conflicts", headers=login(client, MODERATOR)).json()


def decide(client: TestClient, conflict: dict[str, Any], action: str) -> None:
    url = f"{API}/moderation/conflicts/{conflict['row']['id']}"
    assert client.post(url, headers=login(client, MODERATOR), json={"action": action}).status_code == 204


def statuses(db: Session) -> dict[str, str]:
    db.expire_all()
    return {s.course_code: s.status for s in db.scalars(select(ClassSession))}


# ------------------------------------------------------------------ what an approval removes


def test_the_moderator_sees_the_classes_an_approval_removes(client: TestClient, world: World) -> None:
    publish(client, STUDENT, "A", [CSE101, CSE102])
    upload_id = submit(client, STUDENT, "A", [CSE101])

    change = client.get(f"{API}/uploads/{upload_id}", headers=login(client, MODERATOR)).json()["change"]
    assert change["current"] == 2
    assert [c["course_code"] for c in change["removed"]] == ["CSE102"]
    assert client.get(f"{API}/uploads/{upload_id}", headers=login(client, STUDENT)).json()["change"] is None


def test_an_approval_counts_and_logs_only_classes_that_are_gone(client: TestClient, world: World) -> None:
    publish(client, STUDENT, "A", [CSE101, CSE102])
    counts = publish(client, STUDENT, "A", [CSE101])
    assert counts["removed"] == 1  # CSE101 came back, so it was not removed

    entry = client.get(f"{API}/admin/audit", headers=login(client, ADMIN)).json()[0]
    assert (entry["action"], entry["actor_email"]) == ("upload.approve", MODERATOR)
    assert entry["detail"]["removed"] == ["CSE102 Sun 11:00"]


def test_a_first_routine_removes_nothing(client: TestClient, world: World) -> None:
    upload_id = submit(client, STUDENT, "A", [CSE101])
    change = client.get(f"{API}/uploads/{upload_id}", headers=login(client, MODERATOR)).json()["change"]
    assert change == {"current": 0, "removed": [], "open_conflicts": 0}


def test_losing_half_the_routine_needs_a_moderator_who_saw_it(client: TestClient, world: World, db: Session) -> None:
    """Not only on the staff screen: a routine read badly would empty the rooms of the rest."""
    publish(client, STUDENT, "A", [CSE101, CSE102])
    upload_id = submit(client, STUDENT, "A", [CSE101])
    for removes in (None, 0, 2):  # did not look, or looked before another upload changed it
        refused = review(client, upload_id, removes)
        assert (refused.status_code, refused.json()["detail"]["code"]) == (409, "removes_classes")
        assert "1 of 2" in refused.json()["detail"]["message"]
    assert statuses(db) == {"CSE101": "published", "CSE102": "published"}
    assert review(client, upload_id, 1).status_code == 200


# ------------------------------------------------------------------ conflicts


def test_a_newer_routine_closes_the_sections_old_conflicts(client: TestClient, world: World, db: Session) -> None:
    publish(client, STUDENT, "A", [CSE101])
    publish(client, OTHER_STUDENT, "B", [CLAIM])
    upload_id = submit(client, OTHER_STUDENT, "B", [CSE102])
    change = client.get(f"{API}/uploads/{upload_id}", headers=login(client, MODERATOR)).json()["change"]
    assert change["open_conflicts"] == 1

    assert approve(client, upload_id)["superseded"] == 1
    assert conflicts(client) == []
    assert statuses(db) == {"CSE101": "published", "CSE102": "published"}


def test_a_held_back_class_is_published_when_the_other_one_goes(client: TestClient, world: World, db: Session) -> None:
    """Otherwise nobody would hold the slot, and the map would call it free."""
    publish(client, STUDENT, "A", [CSE101])
    publish(client, OTHER_STUDENT, "B", [CLAIM])
    assert publish(client, STUDENT, "A", [CSE102])["settled"] == 1
    assert conflicts(client) == []
    assert statuses(db) == {"CSE101": "retired", "CSE999": "published", "CSE102": "published"}


def test_a_conflict_lists_every_class_in_the_way(client: TestClient, world: World) -> None:
    later = {**CSE101, "start": "10:30", "end": "12:00", "course_code": "CSE103"}
    publish(client, STUDENT, "A", [CSE101, later])
    publish(client, OTHER_STUDENT, "B", [CLAIM])
    assert [s["course_code"] for s in conflicts(client)[0]["existing"]] == ["CSE101", "CSE103"]


def test_a_class_stays_disputed_while_another_claim_is_open(client: TestClient, world: World, db: Session) -> None:
    publish(client, STUDENT, "A", [CSE101])
    publish(client, OTHER_STUDENT, "B", [CLAIM])
    publish(client, "third@example.edu", "C", [{**CLAIM, "course_code": "CSE777"}])
    first, second = conflicts(client)

    decide(client, first, "use_new")
    assert statuses(db) == {"CSE101": "retired", "CSE999": "disputed"}
    decide(client, second, "keep_existing")
    assert statuses(db) == {"CSE101": "retired", "CSE999": "published"}


def test_choosing_a_class_settles_the_same_claim_of_another_section(client: TestClient, world: World, db: Session) -> None:
    publish(client, STUDENT, "A", [CSE101])
    publish(client, OTHER_STUDENT, "B", [CLAIM])
    publish(client, "third@example.edu", "C", [CLAIM])
    decide(client, conflicts(client)[0], "use_new")
    assert conflicts(client) == []
    claimed = db.scalars(select(ClassSession).where(ClassSession.course_code == "CSE999")).one()
    assert [s.label for s in claimed.sections] == ["B", "C"]


def test_an_official_import_settles_claims_it_confirms(client: TestClient, world: World) -> None:
    publish(client, STUDENT, "A", [CSE102])
    publish(client, OTHER_STUDENT, "B", [{**CSE101, "room_text": "102", "start": "11:30", "end": "13:00"}])
    assert len(conflicts(client)) == 1
    import_master(client, world, "campus,day,start,end,course_code,department,batch,section,room,teacher\n"
                                 "main,Sun,11:30,13:00,CSE101,CSE,55,B,102,\n")
    assert conflicts(client) == []


def test_an_official_import_drops_the_old_claims_of_its_sections(client: TestClient, world: World, db: Session) -> None:
    publish(client, STUDENT, "A", [CSE101])
    publish(client, OTHER_STUDENT, "B", [CLAIM])
    import_master(client, world, "campus,day,start,end,course_code,department,batch,section,room,teacher\n"
                                 "main,Sun,11:30,13:00,CSE500,CSE,55,B,103,\n")
    assert conflicts(client) == []
    publish(client, STUDENT, "A", [CSE102])  # CSE101 goes: the claim must not come back for its slot
    assert statuses(db) == {"CSE101": "retired", "CSE102": "published", "CSE500": "published"}


def test_a_disputed_room_is_only_probably_free(client: TestClient, world: World) -> None:
    """CSE999 claims 101 until 11:00. Until a moderator decides, 10:30 cannot be promised."""
    publish(client, STUDENT, "A", [CSE101])
    publish(client, STUDENT, "B", [CSE102])
    assert room_state(availability(client, sunday("10:30")), world.rooms["101"])["state"] == "free"

    publish(client, OTHER_STUDENT, "C", [CLAIM])
    disputed = room_state(availability(client, sunday("10:30")), world.rooms["101"])
    assert (disputed["state"], disputed["disputed"]) == ("probably_free", True)
    assert "disagree" in disputed["reason"]
    assert room_state(availability(client, sunday("10:30")), world.rooms["103"])["state"] == "free"
