"""Which sections count as covered (PRD section 4): a routine with one class in it says nothing
about the rest of the week, so it may not turn "probably free" into "free"."""

from __future__ import annotations

from datetime import date, time

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.config import Settings
from app.domain import SessionSource
from app.models import Section
from app.services.publishing import CandidateRow, apply_row
from tests.conftest import ADMIN, MODERATOR, World, login
from tests.test_api import API, availability, room_state
from tests.test_data_trust import import_master


@pytest.fixture
def settings(settings: Settings) -> Settings:
    return settings.model_copy(update={"min_section_classes": 3})


def give_classes(db: Session, world: World, section_id: int, count: int, course: str) -> None:
    for i in range(count):
        day, hour = (6, 0, 1, 2, 3)[i % 5], 8 + i // 5
        row = CandidateRow(world.rooms["101" if course == "A" else "103"], day, time(hour), time(hour, 50), f"{course}{i}", None, (section_id,))
        apply_row(db, world.semester_id, row, SessionSource.UPLOAD)
    db.commit()


def report(client: TestClient, world: World) -> dict:
    return client.get(f"{API}/admin/coverage", params={"semester_id": world.semester_id}, headers=login(client, ADMIN)).json()


@pytest.mark.parametrize(
    ("a", "b", "state", "thin"),
    [
        (3, 3, "free", []),
        (3, 2, "probably_free", ["B"]),  # below the fixed minimum
        (12, 12, "free", []),
        (14, 4, "probably_free", ["B"]),  # below half of what the department's sections usually have
    ],
)
def test_thin_routines_do_not_count(
    client: TestClient, world: World, db: Session, a: int, b: int, state: str, thin: list[str]
) -> None:
    give_classes(db, world, world.sections["A"], a, "A")
    give_classes(db, world, world.sections["B"], b, "B")
    assert room_state(availability(client), world.rooms["102"])["state"] == state

    sections = report(client, world)["sections"]
    assert [s["label"] for s in sections if s["thin"]] == thin
    assert [s["classes"] for s in sections] == [a, b]
    assert [s["published"] for s in sections] == [s["label"] not in thin for s in sections]


def test_an_official_routine_counts_however_short(client: TestClient, world: World) -> None:
    import_master(client, world)  # one class a week per section
    assert room_state(availability(client), world.rooms["102"])["state"] == "free"
    assert {(s["classes"], s["thin"]) for s in report(client, world)["sections"]} == {(1, False)}


def test_a_section_without_classes_is_missing_not_thin(client: TestClient, world: World, db: Session) -> None:
    db.add(Section(semester_id=world.semester_id, department="CSE", batch="55", label="C"))
    give_classes(db, world, world.sections["A"], 4, "A")
    sections = {s["label"]: s for s in report(client, world)["sections"]}
    assert (sections["C"]["classes"], sections["C"]["thin"], sections["C"]["published"]) == (0, False, False)


def test_the_report_says_which_buildings_have_no_class_at_all(client: TestClient, world: World) -> None:
    assert [b["has_classes"] for b in report(client, world)["buildings"]] == [False]
    import_master(client, world)
    assert [b["has_classes"] for b in report(client, world)["buildings"]] == [True]


# ------------------------------------------------------------------ old semesters


def replace_semester(client: TestClient) -> None:
    admin = login(client, ADMIN)
    new = client.post(f"{API}/admin/semesters", headers=admin,
                      json={"name": "Fall 2026 v2", "starts_on": "2026-09-01", "ends_on": "2026-12-31"}).json()
    assert client.patch(f"{API}/admin/semesters/{new['id']}", headers=admin, json={"status": "active"}).status_code == 200


def test_an_archived_routine_says_nothing_about_today(
    client: TestClient, world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    """An old shared link must not show last month's routine as the rooms' state now."""
    import_master(client, world)
    replace_semester(client)
    monkeypatch.setattr("app.routers.public.today", lambda _settings: date(2026, 12, 6))

    now = availability(client, semester=world.semester_id)
    assert now["semester"] is None
    assert {r["state"] for r in now["rooms"]} == {"unknown"}
    schedule = client.get(f"{API}/rooms/{world.rooms['101']}/schedule", params={"date": "2026-12-06", "semester": world.semester_id})
    assert schedule.json()["blocks"] == []

    before = availability(client, "2026-11-29T09:00:00+06:00", semester=world.semester_id)
    assert room_state(before, world.rooms["101"])["state"] == "occupied"


# ------------------------------------------------------------------ dates the map shows as closed


@pytest.mark.parametrize(
    ("on_date", "start", "end", "status", "words"),
    [
        ("2026-12-11", "10:00", "11:00", 422, "Weekend"),
        ("2026-12-16", "10:00", "11:00", 422, "Victory Day"),
        ("2026-12-13", "18:30", "20:00", 422, "opening hours"),
        ("2026-12-13", "17:00", "19:00", 201, ""),
        ("2027-03-01", "10:00", "11:00", 201, ""),  # next term, not entered yet
    ],
)
def test_a_makeup_class_the_map_would_hide_is_refused(
    client: TestClient, app: FastAPI, world: World, on_date: str, start: str, end: str, status: int, words: str
) -> None:
    client.post(f"{API}/admin/semesters/{world.semester_id}/holidays", headers=login(client, ADMIN),
                json={"on_date": "2026-12-16", "name": "Victory Day"})
    response = client.post(f"{API}/moderation/overrides", headers=login(client, MODERATOR), json={
        "room_id": world.rooms["101"], "on_date": on_date, "kind": "makeup", "start_time": start, "end_time": end,
    })
    assert response.status_code == status, response.text
    assert words in response.text
