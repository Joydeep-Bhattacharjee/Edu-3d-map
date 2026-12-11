"""When a building's empty rooms may be called "free" (PRD section 4): per building, and only
when every department that uses it has handed in enough routines."""

from __future__ import annotations

from datetime import time

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.domain import SessionSource
from app.models import Building, BuildingDepartment, Floor, Room, Section
from app.services.publishing import CandidateRow, apply_row
from tests.conftest import ADMIN, World, login
from tests.test_api import API, availability, room_state
from tests.test_data_trust import MASTER_HEADER, import_master


def add_department(db: Session, world: World, department: str) -> None:
    db.add(BuildingDepartment(building_id=world.building_id, department=department))
    db.commit()


def publish_all_cse(db: Session, world: World) -> None:
    for day, label in enumerate("AB"):
        row = CandidateRow(world.rooms["101"], day, time(8, 30), time(10), f"CSE10{day}", None, (world.sections[label],))
        apply_row(db, world.semester_id, row, SessionSource.UPLOAD)
    db.commit()


def coverage_row(client: TestClient, world: World, building: str = "Academic Building 1") -> dict:
    report = client.get(
        f"{API}/admin/coverage", params={"semester_id": world.semester_id}, headers=login(client, ADMIN)
    ).json()
    return next(b for b in report["buildings"] if b["building"] == building)


def test_free_when_every_section_is_published(client: TestClient, world: World, db: Session) -> None:
    publish_all_cse(db, world)
    assert room_state(availability(client), world.rooms["102"])["state"] == "free"
    assert coverage_row(client, world)["missing_departments"] == []


def test_a_department_without_a_section_list_blocks_free(client: TestClient, world: World, db: Session) -> None:
    add_department(db, world, "EEE")
    publish_all_cse(db, world)
    assert room_state(availability(client), world.rooms["102"])["state"] == "probably_free"
    row = coverage_row(client, world)
    assert (row["confident"], row["ratio"], row["missing_departments"]) == (False, None, ["EEE"])


def test_one_departments_master_does_not_vouch_for_the_others(client: TestClient, world: World, db: Session) -> None:
    add_department(db, world, "EEE")
    db.add_all(Section(semester_id=world.semester_id, department="EEE", batch="31", label=x) for x in "ABCD")
    db.commit()
    import_master(client, world)  # both CSE sections
    assert room_state(availability(client), world.rooms["102"])["state"] == "probably_free"


def test_master_for_every_department_makes_the_building_free(client: TestClient, world: World, db: Session) -> None:
    add_department(db, world, "EEE")
    csv = MASTER_HEADER + "".join(
        f"main,Sun,{start},CSE1{i},{dept},{batch},{label},101,\n"
        for i, (start, dept, batch, label) in enumerate(
            [("08:30,10:00", "CSE", "55", "A"), ("10:00,11:30", "CSE", "55", "B"), ("11:30,13:00", "EEE", "31", "A")], 10
        )
    )
    import_master(client, world, csv)
    assert room_state(availability(client), world.rooms["102"])["state"] == "free"


@pytest.mark.parametrize(("other_department", "state"), [("CSE", "free"), ("EEE", "probably_free")])
def test_a_shared_building_waits_for_every_department(
    client: TestClient, world: World, db: Session, other_department: str, state: str
) -> None:
    """A building that lists no departments is open to all of them."""
    shared = Building(campus_id=world.campus_id, code="HALL", name="Shared Hall")
    other = Building(campus_id=world.campus_id, code="AB9", name="Other",
                     departments=[BuildingDepartment(department=other_department)])
    floor = Floor(building=shared, level=0)
    rooms = [Room(floor=floor, building=shared, code=c, mesh_name=f"HALL_{c}") for c in ("H1", "H2")]
    db.add_all([shared, other, floor, *rooms])
    db.flush()
    row = CandidateRow(rooms[0].id, 2, time(8, 30), time(10), "CSE300", None, (world.sections["A"],))
    apply_row(db, world.semester_id, row, SessionSource.UPLOAD)
    publish_all_cse(db, world)
    assert room_state(availability(client), rooms[1].id)["state"] == state
