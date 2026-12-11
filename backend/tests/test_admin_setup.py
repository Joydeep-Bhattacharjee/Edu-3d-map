"""Setting up real campus data without touching the database by hand (PRD F4, F5)."""

from __future__ import annotations

from datetime import date, time

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.domain import SemesterStatus, SessionSource
from app.models import Semester
from app.services.publishing import CandidateRow, apply_row
from tests.conftest import ADMIN, MODERATOR, STUDENT, World, login
from tests.test_api import API, availability
from tests.test_data_trust import import_master

FOOTPRINT = {"x": 10, "z": -5, "w": 40, "d": 18, "rotation": 90}


@pytest.fixture
def admin(client: TestClient) -> dict[str, str]:
    return login(client, ADMIN)


def building(client: TestClient, building_id: int) -> dict:
    buildings = [b for c in client.get(f"{API}/campuses").json() for b in c["buildings"]]
    return next(b for b in buildings if b["id"] == building_id)


# ------------------------------------------------------------------ campuses


def test_create_and_rename_a_campus(client: TestClient, world: World, admin: dict[str, str]) -> None:
    created = client.post(f"{API}/admin/campuses", headers=admin, json={"slug": "Novus", "name": "Novus Campus", "calendar": "novus"})
    assert created.status_code == 201, created.text
    assert (created.json()["slug"], created.json()["calendar"]) == ("novus", "novus")
    renamed = client.patch(f"{API}/admin/campuses/{created.json()['id']}", headers=admin, json={"name": "City Campus"})
    assert renamed.json()["name"] == "City Campus"
    assert client.post(f"{API}/admin/campuses", headers=admin, json={"slug": "novus", "name": "Twice"}).status_code == 409


@pytest.mark.parametrize("slug", ["", "a b", "../x", "ü"])
def test_a_campus_slug_must_work_in_a_link(client: TestClient, admin: dict[str, str], slug: str) -> None:
    assert client.post(f"{API}/admin/campuses", headers=admin, json={"slug": slug, "name": "X"}).status_code == 422


def test_a_campus_with_classes_keeps_its_calendar(client: TestClient, world: World, admin: dict[str, str]) -> None:
    """Its classes belong to the old calendar's semesters: switching would hide them all."""
    url = f"{API}/admin/campuses/{world.campus_id}"
    assert client.patch(url, headers=admin, json={"calendar": "trial"}).status_code == 200
    assert client.patch(url, headers=admin, json={"calendar": "default"}).status_code == 200
    import_master(client, world)
    refused = client.patch(url, headers=admin, json={"calendar": "trial"})
    assert (refused.status_code, refused.json()["detail"]["code"]) == (409, "calendar_in_use")
    assert client.patch(url, headers=admin, json={"calendar": "default", "name": "Main"}).status_code == 200


# ------------------------------------------------------------------ buildings


def test_update_a_building(client: TestClient, world: World, admin: dict[str, str]) -> None:
    changes = {"name": "Science Block", "footprint": FOOTPRINT, "departments": ["eee", "CSE", "EEE"], "model_url": "/models/ab1.glb", "floors": 3}
    response = client.patch(f"{API}/admin/buildings/{world.building_id}", headers=admin, json=changes)
    assert response.status_code == 200, response.text
    seen = building(client, world.building_id)
    assert (seen["name"], seen["model_url"], seen["footprint"]) == ("Science Block", "/models/ab1.glb", FOOTPRINT)
    assert seen["departments"] == ["CSE", "EEE"]
    assert [f["level"] for f in seen["floors"]] == [0, 1, 2]
    assert len(seen["floors"][0]["rooms"]) == 3


def test_a_building_patch_leaves_other_fields_alone(client: TestClient, world: World, admin: dict[str, str]) -> None:
    before = building(client, world.building_id)
    client.patch(f"{API}/admin/buildings/{world.building_id}", headers=admin, json={"footprint": None})
    assert building(client, world.building_id) == before


@pytest.mark.parametrize(
    "changes",
    [
        {"name": None},
        {"departments": None},
        {"floors": 0},
        {"model_url": "http://example.com/x.glb"},
        {"footprint": {"x": 1, "z": 1}},
        {"footprint": {**FOOTPRINT, "w": 0}},
        {"footprint": {**FOOTPRINT, "x": 1e9}},
    ],
)
def test_a_building_patch_is_validated(client: TestClient, world: World, admin: dict[str, str], changes: dict) -> None:
    assert client.patch(f"{API}/admin/buildings/{world.building_id}", headers=admin, json=changes).status_code == 422


def test_floors_are_never_removed(client: TestClient, world: World, admin: dict[str, str]) -> None:
    url = f"{API}/admin/buildings/{world.building_id}"
    client.patch(url, headers=admin, json={"floors": 3})
    assert client.patch(url, headers=admin, json={"floors": 2}).status_code == 409


# ------------------------------------------------------------------ rooms


def test_delete_a_room_entered_by_mistake(client: TestClient, world: World, admin: dict[str, str]) -> None:
    room = client.post(f"{API}/admin/rooms", headers=admin, json={"floor_id": world.floor_id, "code": "999"}).json()
    client.post(f"{API}/admin/aliases", headers=admin, json={"campus_id": world.campus_id, "alias": "Oops", "room_id": room["id"]})
    assert client.delete(f"{API}/admin/rooms/{room['id']}", headers=admin).status_code == 204
    assert client.get(f"{API}/rooms/{room['id']}/schedule").status_code == 404
    assert client.get(f"{API}/admin/aliases", headers=admin, params={"campus_id": world.campus_id}).json() == []
    assert client.delete(f"{API}/admin/rooms/{room['id']}", headers=admin).status_code == 404


def use_in_class(client: TestClient, world: World, db: Session) -> None:
    row = CandidateRow(world.rooms["103"], 6, time(8), time(9), "CSE1", None, (world.sections["A"],))
    apply_row(db, world.semester_id, row, SessionSource.UPLOAD)
    db.commit()


def use_in_booking(client: TestClient, world: World, db: Session) -> None:
    body = {"room_id": world.rooms["103"], "on_date": "2026-12-06", "kind": "closure"}
    assert client.post(f"{API}/moderation/overrides", headers=login(client, MODERATOR), json=body).status_code == 201


def use_in_report(client: TestClient, world: World, db: Session) -> None:
    body = {"room_id": world.rooms["103"], "note": "wrong"}
    assert client.post(f"{API}/reports", headers=login(client, STUDENT), json=body).status_code == 201


def use_in_waiting_upload(client: TestClient, world: World, db: Session) -> None:
    student = login(client, STUDENT)
    upload = client.post(f"{API}/uploads/manual", headers=student, json={"department": "CSE", "section_label": "A"}).json()
    row = {"weekday": 6, "start": "08:30", "end": "10:00", "course_code": "CSE101", "room_text": "103"}
    client.patch(f"{API}/uploads/{upload['id']}/rows", headers=student, json={"rows": [row]})


@pytest.mark.parametrize("use", [use_in_class, use_in_booking, use_in_report, use_in_waiting_upload])
def test_a_room_in_use_cannot_be_deleted(client: TestClient, world: World, db: Session, admin: dict[str, str], use) -> None:
    use(client, world, db)
    response = client.delete(f"{API}/admin/rooms/{world.rooms['103']}", headers=admin)
    assert (response.status_code, response.json()["detail"]["code"]) == (409, "room_in_use")


# ------------------------------------------------------------------ semesters


def test_dates_cannot_run_into_another_active_semester(client: TestClient, world: World, db: Session, admin: dict[str, str]) -> None:
    spring = Semester(calendar="default", name="Spring", starts_on=date(2027, 1, 15), ends_on=date(2027, 5, 15), status=SemesterStatus.ACTIVE)
    other = Semester(calendar="novus", name="Novus", starts_on=date(2026, 9, 1), ends_on=date(2027, 5, 15), status=SemesterStatus.ACTIVE)
    db.add_all([spring, other])
    db.commit()
    url = f"{API}/admin/semesters/{world.semester_id}"
    refused = client.patch(url, headers=admin, json={"ends_on": "2027-01-15"})
    assert (refused.status_code, refused.json()["detail"]["code"]) == (409, "semester_overlap")
    assert "Spring" in refused.json()["detail"]["message"]
    assert client.patch(url, headers=admin, json={"ends_on": "2027-01-14"}).status_code == 200


def test_a_draft_may_overlap_until_it_is_activated(client: TestClient, world: World, admin: dict[str, str]) -> None:
    draft = client.post(f"{API}/admin/semesters", headers=admin, json={"name": "Next", "starts_on": "2027-01-15", "ends_on": "2027-05-15"}).json()
    moved = client.patch(f"{API}/admin/semesters/{draft['id']}", headers=admin, json={"starts_on": "2026-12-20"})
    assert moved.status_code == 200


def test_overlapping_semesters_always_give_the_same_answer(client: TestClient, world: World, db: Session) -> None:
    """Should not happen, but an old database may hold it: the later semester wins."""
    late = Semester(calendar="default", name="Late", starts_on=date(2026, 12, 1), ends_on=date(2027, 1, 31), status=SemesterStatus.ACTIVE)
    db.add(late)
    db.commit()
    assert availability(client)["semester"]["name"] == "Late"


def test_only_admins_change_campus_data(client: TestClient, world: World) -> None:
    moderator = login(client, MODERATOR)
    assert client.post(f"{API}/admin/campuses", headers=moderator, json={"slug": "x", "name": "X"}).status_code == 403
    assert client.patch(f"{API}/admin/campuses/{world.campus_id}", headers=moderator, json={"name": "X"}).status_code == 403
    assert client.patch(f"{API}/admin/buildings/{world.building_id}", headers=moderator, json={"name": "X"}).status_code == 403
    assert client.delete(f"{API}/admin/rooms/{world.rooms['101']}", headers=moderator).status_code == 403
