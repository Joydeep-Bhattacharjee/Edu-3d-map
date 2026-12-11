"""My routine (PRD P1): a section's week, with that week's cancellations and makeup classes."""

from __future__ import annotations

from fastapi.testclient import TestClient

from tests.conftest import ADMIN, MODERATOR, STUDENT, World, login
from tests.test_api import API
from tests.test_review_trust import CSE101, CSE102, publish

WEEK = {"from": "2026-12-06"}  # a Sunday


def sections(client: TestClient, **params: str) -> dict:
    response = client.get(f"{API}/sections", params={"campus": "main", "date": "2026-12-06", **params})
    assert response.status_code == 200, response.text
    return response.json()


def week(client: TestClient, section_id: int, **params: str) -> list[dict]:
    response = client.get(f"{API}/sections/{section_id}/routine", params=WEEK | params)
    assert response.status_code == 200, response.text
    return response.json()["days"]


def override(client: TestClient, **fields: object) -> None:
    body = {"on_date": "2026-12-06", **fields}
    response = client.post(f"{API}/moderation/overrides", headers=login(client, MODERATOR), json=body)
    assert response.status_code == 201, response.text


def test_sections_are_listed_with_and_without_a_routine(client: TestClient, world: World) -> None:
    publish(client, STUDENT, "A", [CSE101, CSE102])
    body = sections(client)
    assert body["semester"]["name"] == "Fall 2026"
    assert [(s["label"], s["classes"]) for s in body["sections"]] == [("A", 2), ("B", 0)]


def test_no_sections_after_the_semester(client: TestClient, world: World) -> None:
    assert sections(client, date="2027-01-10") == {"semester": None, "sections": []}


def test_a_week_has_seven_days_and_says_why_one_is_closed(client: TestClient, world: World) -> None:
    publish(client, STUDENT, "A", [CSE102, CSE101])
    client.post(f"{API}/admin/semesters/{world.semester_id}/holidays", headers=login(client, ADMIN),
                json={"on_date": "2026-12-08", "name": "Founding day"})
    days = week(client, world.sections["A"])
    assert [d["on_date"] for d in days] == [f"2026-12-{n:02d}" for n in range(6, 13)]
    assert [(c["course_code"], c["start"], c["room_id"]) for c in days[0]["classes"]] == [
        ("CSE101", "08:30", world.rooms["101"]), ("CSE102", "11:00", world.rooms["102"]),
    ]
    assert [d["closed_reason"] for d in days] == [None, None, "Holiday: Founding day", None, None, "Weekend", "Weekend"]


def test_the_week_shows_cancellations_closures_and_makeup_classes(client: TestClient, world: World) -> None:
    publish(client, STUDENT, "A", [CSE101, CSE102])
    publish(client, STUDENT, "B", [{**CSE101, "course_code": "CSE900", "room_text": "103"}])
    session_id = week(client, world.sections["A"])[0]["classes"][0]["session_id"]
    override(client, room_id=world.rooms["101"], kind="cancellation", session_id=session_id)
    override(client, room_id=world.rooms["102"], kind="closure", note="No power")
    for course in ("CSE101", "CSE900"):
        room = world.rooms["103" if course == "CSE101" else "101"]
        override(client, room_id=room, kind="makeup", course_code=course, start_time="14:00", end_time="15:00")

    day = week(client, world.sections["A"])[0]["classes"]
    assert [(c["course_code"], c["kind"], c["cancelled"], c["room_closed"]) for c in day] == [
        ("CSE101", "class", True, False), ("CSE102", "class", False, True), ("CSE101", "makeup", False, False),
    ]
    assert day[2]["room_id"] == world.rooms["103"]
    assert not week(client, world.sections["A"], **{"from": "2026-12-13"})[0]["classes"][0]["cancelled"]


def test_days_outside_the_semester_have_no_classes(client: TestClient, world: World) -> None:
    publish(client, STUDENT, "A", [CSE101])
    day = week(client, world.sections["A"], **{"from": "2027-01-03"})[0]
    assert (day["classes"], day["closed_reason"]) == ([], "Outside the semester dates")


def test_teachers_stay_hidden_and_unknown_sections_are_404(client: TestClient, world: World) -> None:
    publish(client, STUDENT, "A", [{**CSE101, "teacher": "MKH"}])
    assert week(client, world.sections["A"])[0]["classes"][0]["teacher"] is None
    assert client.get(f"{API}/sections/9999/routine").status_code == 404


def test_a_draft_semesters_routine_is_for_staff(client: TestClient, world: World) -> None:
    admin = login(client, ADMIN)
    draft = client.post(f"{API}/admin/semesters", headers=admin,
                        json={"name": "Spring 2027", "starts_on": "2027-01-15", "ends_on": "2027-05-15"}).json()
    csv = "department,batch,label\nCSE,56,Z\n"
    client.post(f"{API}/admin/semesters/{draft['id']}/sections", headers=admin, files={"file": ("s.csv", csv, "text/csv")})
    report = client.get(f"{API}/admin/coverage", params={"semester_id": draft["id"]}, headers=admin).json()
    url = f"{API}/sections/{report['sections'][0]['id']}/routine"
    assert client.get(url).status_code == 404
    assert client.get(url, headers=admin).status_code == 200
