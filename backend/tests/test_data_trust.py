"""When rooms may be called free, and how published data survives moderation and re-imports."""

from __future__ import annotations

from datetime import time
from pathlib import Path

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.domain import SessionSource, SessionStatus
from app.models import Building, ClassSession, Floor, Room
from app.services.publishing import CandidateRow, apply_row
from tests.conftest import ADMIN, MODERATOR, OTHER_STUDENT, STUDENT, World, login
from tests.test_api import API, availability, publish_class, room_state, routine_pdf, upload_pdf

MASTER_HEADER = "campus,day,start,end,course_code,department,batch,section,room,teacher\n"
MASTER_ROWS = MASTER_HEADER + "main,Sun,08:30,10:00,CSE101,CSE,55,A,101,MKH\nmain,Sun,08:30,10:00,CSE101,CSE,55,B,101,MKH\n"


def import_master(client: TestClient, world: World, csv: str = MASTER_ROWS) -> dict:
    response = client.post(f"{API}/admin/import", headers=login(client, ADMIN), data={"semester_id": str(world.semester_id)},
                           files={"file": ("master.csv", csv.encode(), "text/csv")})
    assert response.status_code == 200, response.text
    return response.json()


def add_empty_building(db: Session, world: World) -> int:
    building = Building(campus_id=world.campus_id, code="AB2", name="Academic Building 2")
    floor = Floor(building=building, level=0)
    room = Room(floor=floor, building=building, code="201", mesh_name="MAIN_AB2_F0_R201")
    db.add_all([building, floor, room])
    db.commit()
    return room.id


def submit_conflicting_row(client: TestClient, tmp_path: Path, time_range: str) -> dict:
    """Section B claims room 101 for CSE999; a moderator approves, which opens a conflict."""
    other = login(client, OTHER_STUDENT)
    upload = upload_pdf(client, other, routine_pdf(tmp_path, "b.pdf", [["Sun", time_range, "CSE999", "B", "101", ""]]), "B")
    rows = [{**r["fields"], "id": r["id"]} for r in client.get(f"{API}/uploads/{upload['id']}", headers=other).json()["rows"]]
    client.patch(f"{API}/uploads/{upload['id']}/rows", headers=other, json={"rows": rows, "submit": True})
    moderator = login(client, MODERATOR)
    client.post(f"{API}/uploads/{upload['id']}/review", headers=moderator, json={"action": "approve"})
    return client.get(f"{API}/moderation/conflicts", headers=moderator).json()[0]


# ------------------------------------------------------------------ no data is never free


def test_master_import_does_not_make_buildings_without_classes_free(client: TestClient, world: World, db: Session) -> None:
    empty_room = add_empty_building(db, world)
    import_master(client, world)
    body = availability(client)
    assert room_state(body, world.rooms["102"])["state"] == "free"
    assert room_state(body, empty_room)["state"] == "unknown"


def test_building_without_published_classes_stays_unknown(client: TestClient, world: World, db: Session, tmp_path: Path) -> None:
    empty_room = add_empty_building(db, world)
    publish_class(client, tmp_path, world)
    body = availability(client)
    assert room_state(body, world.rooms["102"])["state"] == "probably_free"
    assert room_state(body, empty_room)["state"] == "unknown"


def test_coverage_report_matches_the_map(client: TestClient, world: World, db: Session) -> None:
    add_empty_building(db, world)
    import_master(client, world)
    report = client.get(f"{API}/admin/coverage", params={"semester_id": world.semester_id}, headers=login(client, ADMIN)).json()
    confident = {b["building"]: b["confident"] for b in report["buildings"]}
    assert confident == {"Academic Building 1": True, "Academic Building 2": False}


# ------------------------------------------------------------------ conflicts


def test_use_new_cannot_replace_an_official_class(client: TestClient, world: World, tmp_path: Path) -> None:
    import_master(client, world)
    conflict = submit_conflicting_row(client, tmp_path, "09:00-10:30")

    response = client.post(f"{API}/moderation/conflicts/{conflict['row']['id']}", headers=login(client, MODERATOR),
                           json={"action": "use_new"})

    assert response.status_code == 409
    assert room_state(availability(client), world.rooms["101"])["current"]["course_code"] == "CSE101"


def test_keep_existing_releases_every_overlapped_class(client: TestClient, world: World, db: Session, tmp_path: Path) -> None:
    for course, start, end in (("CSE101", time(8, 30), time(9, 30)), ("CSE102", time(9, 30), time(10, 30))):
        apply_row(db, world.semester_id, CandidateRow(world.rooms["101"], 6, start, end, course, None, (world.sections["A"],)),
                  SessionSource.UPLOAD)
    db.commit()
    conflict = submit_conflicting_row(client, tmp_path, "09:00-10:00")

    client.post(f"{API}/moderation/conflicts/{conflict['row']['id']}", headers=login(client, MODERATOR),
                json={"action": "keep_existing"})

    db.expire_all()
    assert set(db.scalars(select(ClassSession.status))) == {SessionStatus.PUBLISHED}


# ------------------------------------------------------------------ semesters


def test_activating_a_later_semester_keeps_the_current_one(client: TestClient, world: World) -> None:
    admin = login(client, ADMIN)
    spring = client.post(f"{API}/admin/semesters", headers=admin, json={
        "name": "Spring 2027", "starts_on": "2027-01-15", "ends_on": "2027-05-15",
    }).json()
    client.patch(f"{API}/admin/semesters/{spring['id']}", headers=admin, json={"status": "active"})
    statuses = {s["id"]: s["status"] for s in client.get(f"{API}/semesters").json()}
    assert statuses == {world.semester_id: "active", spring["id"]: "active"}
    assert availability(client)["semester"]["id"] == world.semester_id


def test_activating_an_overlapping_semester_archives_the_old_one(client: TestClient, world: World) -> None:
    admin = login(client, ADMIN)
    redo = client.post(f"{API}/admin/semesters", headers=admin, json={
        "name": "Fall 2026 (fixed)", "starts_on": "2026-09-01", "ends_on": "2026-12-31",
    }).json()
    client.patch(f"{API}/admin/semesters/{redo['id']}", headers=admin, json={"status": "active"})
    statuses = {s["id"]: s["status"] for s in client.get(f"{API}/semesters").json()}
    assert statuses[world.semester_id] == "archived"


def test_semester_fields_cannot_be_set_to_null(client: TestClient, world: World) -> None:
    admin = login(client, ADMIN)
    for field in ("name", "starts_on", "ends_on", "opens_at", "closes_at", "weekend_days"):
        response = client.patch(f"{API}/admin/semesters/{world.semester_id}", headers=admin, json={field: None})
        assert response.status_code == 422, field


# ------------------------------------------------------------------ cancellations


def cancel_sunday_class(client: TestClient, world: World) -> int:
    schedule = client.get(f"{API}/rooms/{world.rooms['101']}/schedule", params={"date": "2026-12-06"}).json()
    session_id = schedule["blocks"][0]["session_id"]
    created = client.post(f"{API}/moderation/overrides", headers=login(client, MODERATOR), json={
        "room_id": world.rooms["101"], "on_date": "2026-12-06", "kind": "cancellation", "session_id": session_id,
    })
    assert created.status_code == 201, created.text
    return session_id


def test_cancellation_survives_a_master_reimport(client: TestClient, world: World) -> None:
    import_master(client, world)
    cancel_sunday_class(client, world)
    import_master(client, world)
    assert room_state(availability(client), world.rooms["101"])["state"] == "free"


def test_cancellation_survives_a_section_reupload(client: TestClient, world: World, tmp_path: Path) -> None:
    publish_class(client, tmp_path, world)
    cancel_sunday_class(client, world)
    student = login(client, STUDENT)
    manual = client.post(f"{API}/uploads/manual", headers=student, json={"department": "CSE", "batch": "55", "section_label": "A"})
    # A changed routine (one class added) goes to review; approving it retires and republishes CSE101.
    rows = [
        {"weekday": 6, "start": "08:30", "end": "10:00", "course_code": "CSE101", "room_text": "101"},
        {"weekday": 6, "start": "11:00", "end": "12:00", "course_code": "CSE102", "room_text": "102"},
    ]
    submitted = client.patch(f"{API}/uploads/{manual.json()['id']}/rows", headers=student, json={"rows": rows, "submit": True})
    assert submitted.json()["status"] == "submitted", submitted.text
    review = client.post(f"{API}/uploads/{manual.json()['id']}/review", headers=login(client, MODERATOR), json={"action": "approve"})
    assert review.status_code == 200, review.text
    assert room_state(availability(client), world.rooms["101"])["state"] != "occupied"


def test_cannot_cancel_a_retired_class(client: TestClient, world: World) -> None:
    import_master(client, world)
    schedule = client.get(f"{API}/rooms/{world.rooms['101']}/schedule", params={"date": "2026-12-06"}).json()
    old_id = schedule["blocks"][0]["session_id"]
    import_master(client, world, MASTER_HEADER + "main,Sun,11:00,12:00,CSE200,CSE,55,A,101,\n")
    response = client.post(f"{API}/moderation/overrides", headers=login(client, MODERATOR), json={
        "room_id": world.rooms["101"], "on_date": "2026-12-06", "kind": "cancellation", "session_id": old_id,
    })
    assert response.status_code == 422


# ------------------------------------------------------------------ Postgres column limits


def test_master_import_rejects_values_longer_than_the_columns(client: TestClient, world: World) -> None:
    csv = MASTER_HEADER + f"main,Sun,08:30,10:00,CSE101,{'X' * 40},55,A,101,{'T' * 130}\n"
    response = client.post(f"{API}/admin/import", headers=login(client, ADMIN), data={"semester_id": str(world.semester_id)},
                           files={"file": ("master.csv", csv.encode(), "text/csv")})
    assert response.status_code == 422
    errors = " ".join(response.json()["detail"]["errors"])
    assert "department" in errors and "teacher" in errors


def test_manual_upload_rejects_a_department_longer_than_the_column(client: TestClient, world: World) -> None:
    response = client.post(f"{API}/uploads/manual", headers=login(client, OTHER_STUDENT),
                           json={"department": "X" * 40, "section_label": "A"})
    assert response.status_code == 422
