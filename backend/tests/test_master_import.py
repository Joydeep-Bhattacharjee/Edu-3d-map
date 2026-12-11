"""Master routine and section list imports (PRD F5): each file speaks only for its departments."""

from __future__ import annotations

from datetime import time

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.domain import SessionSource, SessionStatus
from app.models import Building, Campus, ClassSession, Floor, Room, Section
from app.services.publishing import CandidateRow, apply_row
from tests.conftest import ADMIN, World, login
from tests.test_api import API
from tests.test_data_trust import MASTER_HEADER, import_master

CSE = MASTER_HEADER + "main,Sun,08:30,10:00,CSE101,CSE,55,A,101,\n"
EEE = MASTER_HEADER + "main,Mon,08:30,10:00,EEE201,EEE,31,A,102,\n"


def active_classes(db: Session) -> dict[str, set[str]]:
    """Course code to the "DEPT label" of each linked section."""
    db.expire_all()
    sessions = db.scalars(select(ClassSession).where(ClassSession.status != SessionStatus.RETIRED)).all()
    return {s.course_code: {f"{x.department} {x.label}" for x in s.sections} for s in sessions}


def import_errors(client: TestClient, world: World, csv: str) -> list[str]:
    response = client.post(
        f"{API}/admin/import",
        headers=login(client, ADMIN),
        data={"semester_id": str(world.semester_id)},
        files={"file": ("master.csv", csv.encode(), "text/csv")},
    )
    assert response.status_code == 422, response.text
    return response.json()["detail"]["errors"]


def import_sections(client: TestClient, world: World, csv: str) -> dict:
    response = client.post(
        f"{API}/admin/semesters/{world.semester_id}/sections",
        headers=login(client, ADMIN),
        files={"file": ("sections.csv", csv.encode(), "text/csv")},
    )
    assert response.status_code == 200, response.text
    return response.json()["counts"]


def expected(db: Session) -> set[str]:
    db.expire_all()
    rows = db.scalars(select(Section).where(Section.is_expected.is_(True)))
    return {f"{s.department} {s.batch} {s.label}" for s in rows}


# ------------------------------------------------------------------ one file per department


def test_a_second_departments_file_keeps_the_first(client: TestClient, world: World, db: Session) -> None:
    import_master(client, world, CSE)
    import_master(client, world, EEE)
    assert active_classes(db) == {"CSE101": {"CSE A"}, "EEE201": {"EEE A"}}


def test_a_new_file_replaces_its_own_departments(client: TestClient, world: World, db: Session) -> None:
    import_master(client, world, CSE)
    import_master(client, world, EEE)
    import_master(client, world, MASTER_HEADER + "main,Tue,08:30,10:00,CSE110,CSE,55,A,103,\n")
    assert active_classes(db) == {"CSE110": {"CSE A"}, "EEE201": {"EEE A"}}


def test_a_class_shared_by_two_departments_keeps_the_other_one(client: TestClient, world: World, db: Session) -> None:
    shared = "main,Sun,08:30,10:00,MAT101"
    import_master(client, world, MASTER_HEADER + f"{shared},CSE,55,A,101,\n{shared},EEE,31,A,101,\n")
    import_master(client, world, MASTER_HEADER + "main,Tue,08:30,10:00,CSE110,CSE,55,A,103,\n")
    assert active_classes(db) == {"MAT101": {"EEE A"}, "CSE110": {"CSE A"}}


def test_the_same_class_in_two_files_is_one_class(client: TestClient, world: World, db: Session) -> None:
    import_master(client, world, MASTER_HEADER + "main,Sun,08:30,10:00,MAT101,CSE,55,A,101,\n")
    import_master(client, world, MASTER_HEADER + "main,Sun,08:30,10:00,MAT101,EEE,31,A,101,\n")
    assert active_classes(db) == {"MAT101": {"CSE A", "EEE A"}}


def test_a_clash_with_another_departments_file_is_refused(client: TestClient, world: World, db: Session) -> None:
    import_master(client, world, CSE)
    errors = import_errors(client, world, MASTER_HEADER + "main,Sun,09:00,10:30,EEE201,EEE,31,A,101,\n")
    assert len(errors) == 1
    assert "line 2" in errors[0] and "CSE101" in errors[0]
    assert active_classes(db) == {"CSE101": {"CSE A"}}


def test_an_official_class_keeps_other_departments_uploads_attached(client: TestClient, world: World, db: Session) -> None:
    eng = Section(semester_id=world.semester_id, department="ENG", batch="20", label="A")
    db.add(eng)
    db.flush()
    slot = (world.rooms["101"], 6, time(8, 30), time(10), "CSE101", None)
    apply_row(db, world.semester_id, CandidateRow(*slot, (world.sections["B"], eng.id)), SessionSource.UPLOAD)
    db.commit()
    counts = import_master(client, world, CSE)["counts"]
    # The file is the last word on CSE (section B is not in this class) and silent on ENG.
    assert active_classes(db) == {"CSE101": {"CSE A", "ENG A"}}
    assert counts["sessions"] == 1


# ------------------------------------------------------------------ rooms


@pytest.fixture
def two_campuses(world: World, db: Session) -> dict[str, int]:
    """Room 101 also exists in AB2 on the main campus, and 102 also on a second campus."""
    novus = Campus(slug="novus", name="Novus", calendar="default")
    ab2 = Building(campus_id=world.campus_id, code="AB2", name="Academic Building 2")
    tower = Building(campus=novus, code="NT", name="Tower")
    rooms = {}
    for building, code in ((ab2, "101"), (tower, "102")):
        floor = Floor(building=building, level=0)
        rooms[building.code] = Room(floor=floor, building=building, code=code, mesh_name=f"{building.code}_{code}")
    db.add_all([novus, ab2, tower, *rooms.values()])
    db.commit()
    return {code: room.id for code, room in rooms.items()}


def test_rooms_are_looked_up_on_the_rows_campus(client: TestClient, world: World, db: Session, two_campuses: dict[str, int]) -> None:
    import_master(client, world, MASTER_HEADER + "main,Sun,08:30,10:00,CSE101,CSE,55,A,102,\nnovus,Mon,08:30,10:00,CSE102,CSE,55,A,102,\n")
    rooms = dict(db.execute(select(ClassSession.course_code, ClassSession.room_id)).tuples().all())
    assert rooms == {"CSE101": world.rooms["102"], "CSE102": two_campuses["NT"]}


def test_an_ambiguous_room_is_never_guessed(client: TestClient, world: World, two_campuses: dict[str, int]) -> None:
    errors = import_errors(client, world, MASTER_HEADER + "main,Sun,08:30,10:00,CSE101,CSE,55,A,101,\n")
    assert len(errors) == 1
    assert "AB1-101" in errors[0] and "AB2-101" in errors[0]


# ------------------------------------------------------------------ expected sections


def test_a_section_list_replaces_its_departments_list(client: TestClient, world: World, db: Session) -> None:
    import_sections(client, world, "department,batch,label\nEEE,31,A\n")
    assert expected(db) == {"CSE 55 A", "CSE 55 B", "EEE 31 A"}
    counts = import_sections(client, world, "department,batch,label\nCSE,56,A\nCSE,55,A\nCSE,55,A\n")
    assert expected(db) == {"CSE 55 A", "CSE 56 A", "EEE 31 A"}
    assert counts == {"sections": 2, "removed": 1}


def test_a_section_taken_off_the_list_keeps_its_classes(client: TestClient, world: World, db: Session) -> None:
    import_master(client, world, CSE)
    import_sections(client, world, "department,batch,label\nCSE,55,B\n")
    assert active_classes(db) == {"CSE101": {"CSE A"}}
