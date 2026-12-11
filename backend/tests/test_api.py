"""HTTP API: public reads, auth and roles, the upload-to-publish flow, moderation and admin."""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from tests.conftest import (
    ADMIN,
    MODERATOR,
    OTHER_STUDENT,
    ROUTINE_HEADER,
    STUDENT,
    World,
    login,
    make_table_pdf,
)

API = "/api/v1"
SUNDAY_0900 = "2026-12-06T09:00:00+06:00"


def availability(client: TestClient, at: str = SUNDAY_0900, headers: dict | None = None, **params) -> dict:
    response = client.get(f"{API}/availability", params={"campus": "main", "at": at, **params}, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def room_state(body: dict, room_id: int) -> dict:
    return next(r for r in body["rooms"] if r["room_id"] == room_id)


def upload_pdf(client: TestClient, headers: dict, path: Path, section: str = "A") -> dict:
    with path.open("rb") as handle:
        response = client.post(
            f"{API}/uploads",
            headers=headers,
            files={"file": (path.name, handle, "application/pdf")},
            data={"department": "CSE", "batch": "55", "section_label": section},
        )
    assert response.status_code == 202, response.text
    return response.json()


def routine_pdf(tmp_path: Path, name: str, rows: list[list[str]]) -> Path:
    return make_table_pdf(tmp_path / name, [ROUTINE_HEADER, *rows])


def publish_class(client: TestClient, tmp_path: Path, world: World) -> int:
    """Upload, submit and approve one Sunday 08:30-10:00 CSE101 class in room 101."""
    student = login(client, STUDENT)
    upload = upload_pdf(client, student, routine_pdf(tmp_path, "a.pdf", [["Sun", "08:30-10:00", "CSE101", "A", "R-101", "MKH"]]))
    detail = client.get(f"{API}/uploads/{upload['id']}", headers=student).json()
    assert detail["status"] == "parsed", detail
    rows = [{**r["fields"], "id": r["id"]} for r in detail["rows"]]
    submitted = client.patch(f"{API}/uploads/{upload['id']}/rows", headers=student, json={"rows": rows, "submit": True})
    assert submitted.json()["status"] == "submitted", submitted.text
    review = client.post(f"{API}/uploads/{upload['id']}/review", headers=login(client, MODERATOR), json={"action": "approve"})
    assert review.status_code == 200, review.text
    return upload["id"]


# ------------------------------------------------------------------ public reads


def test_campus_tree(client: TestClient, world: World) -> None:
    campuses = client.get(f"{API}/campuses").json()
    building = campuses[0]["buildings"][0]
    assert building["departments"] == ["CSE"]
    assert [r["code"] for r in building["floors"][0]["rooms"]] == ["101", "102", "103"]


def test_unknown_campus_is_404(client: TestClient, world: World) -> None:
    response = client.get(f"{API}/availability", params={"campus": "nowhere"})
    assert response.status_code == 404
    assert response.json()["detail"]["code"] == "not_found"


def test_no_data_means_unknown_not_free(client: TestClient, world: World) -> None:
    body = availability(client)
    assert {r["state"] for r in body["rooms"]} == {"unknown"}


def test_weekend_and_off_hours_are_closed(client: TestClient, world: World) -> None:
    assert availability(client, "2026-12-11T10:00:00+06:00")["counts"]["closed"] == 3
    assert availability(client, "2026-12-06T19:00:00+06:00")["counts"]["closed"] == 3


def test_after_semester_end_is_unknown(client: TestClient, world: World) -> None:
    assert availability(client, "2027-01-03T10:00:00+06:00")["semester"] is None


def test_security_headers(client: TestClient, world: World) -> None:
    assert client.get(f"{API}/campuses").headers["X-Content-Type-Options"] == "nosniff"


# ------------------------------------------------------------------ auth


def test_me_requires_sign_in(client: TestClient) -> None:
    assert client.get(f"{API}/me").status_code == 401


def test_non_university_email_is_refused(client: TestClient) -> None:
    assert client.post(f"{API}/auth/dev-login", json={"email": "someone@gmail.com"}).status_code == 403


def test_admin_email_gets_admin_role(client: TestClient) -> None:
    assert client.get(f"{API}/me", headers=login(client, ADMIN)).json()["role"] == "admin"


def test_tampered_token_is_rejected(client: TestClient) -> None:
    headers = login(client, STUDENT)
    headers["Authorization"] += "x"
    assert client.get(f"{API}/me", headers=headers).status_code == 401


def test_student_cannot_use_admin_or_moderator_endpoints(client: TestClient, world: World) -> None:
    student = login(client, STUDENT)
    assert client.get(f"{API}/admin/users", headers=student).status_code == 403
    assert client.get(f"{API}/moderation/conflicts", headers=student).status_code == 403


# ------------------------------------------------------------------ uploads


def test_upload_to_publish_flow(client: TestClient, world: World, tmp_path: Path) -> None:
    publish_class(client, tmp_path, world)
    body = availability(client)
    occupied = room_state(body, world.rooms["101"])
    assert occupied["state"] == "occupied"
    assert occupied["until"] == "10:00"
    assert occupied["current"]["teacher"] is None  # teacher names hidden by default
    # Section A of 2 expected sections published: 50% coverage, so other rooms are only "probably free".
    assert room_state(body, world.rooms["102"])["state"] == "probably_free"
    assert room_state(availability(client, "2026-12-06T10:00:00+06:00"), world.rooms["101"])["state"] == "probably_free"


def test_second_section_sharing_a_class_completes_coverage_after_review(client: TestClient, world: World, tmp_path: Path) -> None:
    publish_class(client, tmp_path, world)
    other = login(client, OTHER_STUDENT)
    manual = client.post(f"{API}/uploads/manual", headers=other, json={"department": "CSE", "batch": "55", "section_label": "B"})
    assert manual.status_code == 201
    row = {"weekday": 6, "start": "08:30", "end": "10:00", "course_code": "CSE 101", "room_text": "101"}
    result = client.patch(f"{API}/uploads/{manual.json()['id']}/rows", headers=other, json={"rows": [row], "submit": True})
    assert result.json()["status"] == "submitted"
    review = client.post(f"{API}/uploads/{manual.json()['id']}/review", headers=login(client, MODERATOR), json={"action": "approve"})
    assert review.json()["counts"]["merged"] == 1
    # Both expected sections now publish a routine: coverage 100%, rooms are confidently free.
    assert room_state(availability(client), world.rooms["102"])["state"] == "free"


def test_conflicting_upload_marks_room_disputed(client: TestClient, world: World, tmp_path: Path) -> None:
    publish_class(client, tmp_path, world)
    other = login(client, OTHER_STUDENT)
    upload = upload_pdf(client, other, routine_pdf(tmp_path, "b.pdf", [["Sun", "09:00-10:30", "CSE999", "B", "101", ""]]), "B")
    rows = [{**r["fields"], "id": r["id"]} for r in client.get(f"{API}/uploads/{upload['id']}", headers=other).json()["rows"]]
    client.patch(f"{API}/uploads/{upload['id']}/rows", headers=other, json={"rows": rows, "submit": True})
    moderator = login(client, MODERATOR)
    review = client.post(f"{API}/uploads/{upload['id']}/review", headers=moderator, json={"action": "approve"})
    assert review.json()["counts"]["conflict"] == 1

    assert room_state(availability(client), world.rooms["101"])["disputed"] is True
    conflicts = client.get(f"{API}/moderation/conflicts", headers=moderator).json()
    assert conflicts[0]["existing"][0]["course_code"] == "CSE101"

    decided = client.post(f"{API}/moderation/conflicts/{conflicts[0]['row']['id']}", headers=moderator, json={"action": "keep_existing"})
    assert decided.status_code == 204
    assert room_state(availability(client), world.rooms["101"])["disputed"] is False


def test_unmatched_room_blocks_submit(client: TestClient, world: World, tmp_path: Path) -> None:
    student = login(client, STUDENT)
    upload = upload_pdf(client, student, routine_pdf(tmp_path, "c.pdf", [["Sun", "08:30-10:00", "CSE101", "A", "Room 999", ""]]))
    detail = client.get(f"{API}/uploads/{upload['id']}", headers=student).json()
    assert detail["rows"][0]["issue"] == "unmatched_room"
    rows = [{**r["fields"], "id": r["id"]} for r in detail["rows"]]
    response = client.patch(f"{API}/uploads/{upload['id']}/rows", headers=student, json={"rows": rows, "submit": True})
    assert response.status_code == 422
    rows[0]["room_text"] = "102"
    fixed = client.patch(f"{API}/uploads/{upload['id']}/rows", headers=student, json={"rows": rows, "submit": True})
    assert fixed.json()["status"] == "submitted"
    assert fixed.json()["rows"][0]["raw_text"]  # original row text kept for the reviewer


def test_non_pdf_is_rejected(client: TestClient, world: World) -> None:
    response = client.post(
        f"{API}/uploads", headers=login(client, STUDENT),
        files={"file": ("routine.pdf", b"<html>not a pdf</html>", "application/pdf")},
        data={"department": "CSE", "section_label": "A"},
    )
    assert response.status_code == 415


def test_oversized_pdf_is_rejected(client: TestClient, world: World) -> None:
    response = client.post(
        f"{API}/uploads", headers=login(client, STUDENT),
        files={"file": ("big.pdf", b"%PDF-" + b"0" * (5 * 1024 * 1024), "application/pdf")},
        data={"department": "CSE", "section_label": "A"},
    )
    assert response.status_code == 413


def test_duplicate_pdf_is_rejected(client: TestClient, world: World, tmp_path: Path) -> None:
    student = login(client, STUDENT)
    path = routine_pdf(tmp_path, "d.pdf", [["Sun", "08:30-10:00", "CSE101", "A", "101", ""]])
    upload_pdf(client, student, path)
    with path.open("rb") as handle:
        response = client.post(f"{API}/uploads", headers=student, files={"file": ("d.pdf", handle, "application/pdf")},
                               data={"department": "CSE", "section_label": "A"})
    assert response.status_code == 409


def test_upload_rate_limit(client: TestClient, world: World) -> None:
    student = login(client, STUDENT)
    body = {"department": "CSE", "section_label": "A"}
    codes = [client.post(f"{API}/uploads/manual", headers=student, json=body).status_code for _ in range(4)]
    assert codes == [201, 201, 201, 429]


def test_uploads_are_private_to_owner_and_staff(client: TestClient, world: World) -> None:
    upload = client.post(f"{API}/uploads/manual", headers=login(client, STUDENT), json={"department": "CSE", "section_label": "A"}).json()
    assert client.get(f"{API}/uploads/{upload['id']}", headers=login(client, OTHER_STUDENT)).status_code == 404
    staff_view = client.get(f"{API}/uploads/{upload['id']}", headers=login(client, MODERATOR)).json()
    assert staff_view["uploader_email"] == STUDENT


def test_student_cannot_review(client: TestClient, world: World) -> None:
    upload = client.post(f"{API}/uploads/manual", headers=login(client, STUDENT), json={"department": "CSE", "section_label": "A"}).json()
    response = client.post(f"{API}/uploads/{upload['id']}/review", headers=login(client, STUDENT), json={"action": "approve"})
    assert response.status_code == 403


def test_scanned_pdf_fails_with_manual_entry_hint(client: TestClient, world: World, tmp_path: Path) -> None:
    from reportlab.pdfgen import canvas

    path = tmp_path / "scan.pdf"
    pdf = canvas.Canvas(str(path))
    pdf.rect(50, 50, 300, 300, fill=1)
    pdf.save()
    student = login(client, STUDENT)
    upload = upload_pdf(client, student, path)
    detail = client.get(f"{API}/uploads/{upload['id']}", headers=student).json()
    assert detail["status"] == "failed"
    assert "manually" in detail["error"]
    assert detail["has_file"] is False  # raw PDF deleted right away


# ------------------------------------------------------------------ moderation and admin


def test_cancellation_frees_room_for_that_date(client: TestClient, world: World, tmp_path: Path) -> None:
    publish_class(client, tmp_path, world)
    moderator = login(client, MODERATOR)
    schedule = client.get(f"{API}/rooms/{world.rooms['101']}/schedule", params={"date": "2026-12-06"}).json()
    session_id = schedule["blocks"][0]["session_id"]
    missing = client.post(f"{API}/moderation/overrides", headers=moderator,
                          json={"room_id": world.rooms["101"], "on_date": "2026-12-06", "kind": "cancellation"})
    assert missing.status_code == 422
    created = client.post(f"{API}/moderation/overrides", headers=moderator, json={
        "room_id": world.rooms["101"], "on_date": "2026-12-06", "kind": "cancellation", "session_id": session_id,
    })
    assert created.status_code == 201, created.text
    assert room_state(availability(client), world.rooms["101"])["state"] != "occupied"
    assert room_state(availability(client, "2026-12-13T09:00:00+06:00"), world.rooms["101"])["state"] == "occupied"


def test_reports_flow_with_rate_limit(client: TestClient, world: World) -> None:
    student = login(client, STUDENT)
    body = {"room_id": world.rooms["101"], "note": "There is a class here right now"}
    codes = [client.post(f"{API}/reports", headers=student, json=body).status_code for _ in range(3)]
    assert codes == [201, 201, 429]
    moderator = login(client, MODERATOR)
    reports = client.get(f"{API}/moderation/reports", headers=moderator).json()
    assert len(reports) == 2 and "user_id" not in reports[0]
    resolved = client.patch(f"{API}/moderation/reports/{reports[0]['id']}", headers=moderator, json={"status": "resolved"})
    assert resolved.json()["status"] == "resolved"


def test_master_import_makes_rooms_confidently_free(client: TestClient, world: World) -> None:
    admin = login(client, ADMIN)
    csv = "campus,day,start,end,course_code,department,batch,section,room,teacher\n" \
          "main,Sun,08:30,10:00,CSE101,CSE,55,A,101,MKH\n" \
          "main,Sun,08:30,10:00,CSE101,CSE,55,B,101,MKH\n"
    response = client.post(f"{API}/admin/import", headers=admin, data={"semester_id": str(world.semester_id)},
                           files={"file": ("master.csv", csv.encode(), "text/csv")})
    assert response.status_code == 200, response.text
    assert response.json()["counts"]["sessions"] == 1
    body = availability(client)
    assert room_state(body, world.rooms["101"])["state"] == "occupied"
    assert room_state(body, world.rooms["102"])["state"] == "free"
    assert body["semester"]["has_master_routine"] is True


def test_master_import_is_all_or_nothing(client: TestClient, world: World) -> None:
    csv = "campus,day,start,end,course_code,department,section,room\n" \
          "main,Sun,08:30,10:00,CSE101,CSE,A,101\n" \
          "main,Funday,08:30,10:00,CSE102,CSE,A,101\n" \
          "main,Sun,09:00,10:30,CSE103,CSE,B,101\n"
    response = client.post(f"{API}/admin/import", headers=login(client, ADMIN), data={"semester_id": str(world.semester_id)},
                           files={"file": ("master.csv", csv.encode(), "text/csv")})
    assert response.status_code == 422
    errors = response.json()["detail"]["errors"]
    assert any("Funday" in e for e in errors) and any("overlapping" in e for e in errors)
    assert {r["state"] for r in availability(client)["rooms"]} == {"unknown"}


def test_semester_lifecycle(client: TestClient, world: World) -> None:
    admin = login(client, ADMIN)
    draft = client.post(f"{API}/admin/semesters", headers=admin, json={
        "name": "Spring 2027", "starts_on": "2027-01-15", "ends_on": "2027-05-15", "weekend_days": [4],
    })
    assert draft.status_code == 201
    draft_id = draft.json()["id"]
    assert all(s["id"] != draft_id for s in client.get(f"{API}/semesters").json())  # drafts hidden publicly
    hidden = client.get(f"{API}/availability", params={"campus": "main", "semester": draft_id})
    assert hidden.status_code == 404

    holiday = client.post(f"{API}/admin/semesters/{draft_id}/holidays", headers=admin, json={"on_date": "2027-02-21", "name": "Language Day"})
    assert holiday.json()["holidays"][0]["name"] == "Language Day"

    activated = client.patch(f"{API}/admin/semesters/{draft_id}", headers=admin, json={"status": "active"})
    assert activated.json()["status"] == "active"
    archived = client.patch(f"{API}/admin/semesters/{world.semester_id}", headers=admin, json={"status": "archived"})
    assert archived.json()["status"] == "archived"
    back = client.patch(f"{API}/admin/semesters/{world.semester_id}", headers=admin, json={"status": "active"})
    assert back.status_code == 409


def test_sections_import_and_coverage_report(client: TestClient, world: World) -> None:
    admin = login(client, ADMIN)
    csv = "department,batch,label\nCSE,56,A\nCSE,56,B\n"
    imported = client.post(f"{API}/admin/semesters/{world.semester_id}/sections", headers=admin,
                           files={"file": ("sections.csv", csv.encode(), "text/csv")})
    assert imported.json()["counts"]["sections"] == 2
    report = client.get(f"{API}/admin/coverage", params={"semester_id": world.semester_id}, headers=admin).json()
    assert report["buildings"][0]["expected"] == 2  # the file replaces the department's list
    assert report["buildings"][0]["confident"] is False


def test_rooms_aliases_audit_and_roles(client: TestClient, world: World) -> None:
    admin = login(client, ADMIN)
    room = client.post(f"{API}/admin/rooms", headers=admin, json={"floor_id": world.floor_id, "code": "104"})
    assert room.json()["mesh_name"] == "MAIN_AB1_F0_R104"
    alias = client.post(f"{API}/admin/aliases", headers=admin, json={"campus_id": world.campus_id, "alias": "Lab-1", "room_id": room.json()["id"]})
    assert alias.json()["alias"] == "LAB1"
    duplicate = client.post(f"{API}/admin/aliases", headers=admin, json={"campus_id": world.campus_id, "alias": "lab 1", "room_id": world.rooms["101"]})
    assert duplicate.status_code == 409

    actions = [entry["action"] for entry in client.get(f"{API}/admin/audit", headers=admin).json()]
    assert {"room.create", "alias.add"} <= set(actions)

    me = client.get(f"{API}/me", headers=admin).json()
    assert client.patch(f"{API}/admin/users/{me['id']}", headers=admin, json={"role": "student"}).status_code == 409
    users = client.get(f"{API}/admin/users", headers=admin).json()
    moderator_id = next(u["id"] for u in users if u["email"] == MODERATOR)
    promoted = client.patch(f"{API}/admin/users/{moderator_id}", headers=admin, json={"role": "admin"})
    assert promoted.json()["role"] == "admin"
