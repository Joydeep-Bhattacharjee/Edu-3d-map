"""Room text that fits several rooms (PRD F3 step 4): use the department, otherwise ask."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models import Building, BuildingDepartment, Floor, Room
from tests.conftest import MODERATOR, STUDENT, World, login
from tests.test_api import API


@pytest.fixture
def other_101(world: World, db: Session) -> int:
    """AB2 (BBA only) has a room 101 too."""
    building = Building(campus_id=world.campus_id, code="AB2", name="Academic Building 2",
                        departments=[BuildingDepartment(department="BBA")])
    floor = Floor(building=building, level=0)
    room = Room(floor=floor, building=building, code="101", mesh_name="MAIN_AB2_F0_R101")
    db.add_all([building, floor, room])
    db.commit()
    return room.id


def save_row(client: TestClient, department: str, submit: bool = False, **fields: object) -> tuple[int, dict]:
    student = login(client, STUDENT)
    upload = client.post(f"{API}/uploads/manual", headers=student, json={"department": department, "section_label": "A"}).json()
    row = {"weekday": 6, "start": "08:30", "end": "10:00", "course_code": "CSE101", "room_text": "Room 101", **fields}
    response = client.patch(f"{API}/uploads/{upload['id']}/rows", headers=student, json={"rows": [row], "submit": submit})
    return response.status_code, response.json()


def test_the_department_settles_it_but_asks_for_a_check(client: TestClient, world: World, other_101: int) -> None:
    _, upload = save_row(client, "CSE")
    row = upload["rows"][0]
    assert row["fields"]["room_id"] == world.rooms["101"]
    assert row["issue"] == "room_inferred"
    _, upload = save_row(client, "bba")
    assert upload["rows"][0]["fields"]["room_id"] == other_101


def test_an_inferred_room_can_be_submitted_and_the_moderator_sees_it(client: TestClient, world: World, other_101: int) -> None:
    status, upload = save_row(client, "CSE", submit=True, room_id=world.rooms["101"])
    assert (status, upload["status"]) == (200, "submitted")
    seen = client.get(f"{API}/uploads/{upload['id']}", headers=login(client, MODERATOR)).json()
    assert seen["rows"][0]["issue"] == "room_inferred"


def test_an_unknown_department_gets_the_choices(client: TestClient, world: World, other_101: int) -> None:
    _, upload = save_row(client, "LAW")
    row = upload["rows"][0]
    assert row["issue"] == "ambiguous_room"
    assert row["fields"]["room_id"] is None
    assert row["fields"]["room_candidates"] == sorted([world.rooms["101"], other_101])


def test_an_ambiguous_room_cannot_be_submitted(client: TestClient, world: World, other_101: int) -> None:
    status, body = save_row(client, "LAW", submit=True)
    assert (status, body["detail"]["code"]) == (422, "rows_invalid")


def test_choosing_a_room_settles_it(client: TestClient, world: World, other_101: int) -> None:
    _, upload = save_row(client, "LAW", room_id=other_101)
    row = upload["rows"][0]
    assert (row["fields"]["room_id"], row["issue"], row["fields"]["room_candidates"]) == (other_101, None, [])


def test_the_building_code_is_never_ambiguous(client: TestClient, world: World, other_101: int) -> None:
    _, upload = save_row(client, "CSE", room_text="AB2-101")
    assert (upload["rows"][0]["fields"]["room_id"], upload["rows"][0]["issue"]) == (other_101, None)
