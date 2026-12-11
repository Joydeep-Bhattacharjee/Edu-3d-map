"""PRD section 9: nothing personal from a routine PDF outlives its review."""

from __future__ import annotations

from datetime import timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import Settings
from app.domain import UploadStatus
from app.models import ParsedRow, Upload, utcnow
from app.parser.normalize import scrub_personal_data
from app.parser.routine_pdf import parse_routine_pdf
from app.services.uploads import purge_raw_files
from tests.conftest import MODERATOR, STUDENT, World, login, make_table_pdf
from tests.test_api import API, publish_class, routine_pdf, upload_pdf

CLASS = ["Sun", "08:30-10:00", "CSE101", "A", "101", ""]


def raw_texts(db: Session) -> list[str]:
    db.expire_all()
    return list(db.scalars(select(ParsedRow.raw_text)))


def submitted_upload(client: TestClient, tmp_path: Path, name: str = "p.pdf") -> int:
    student = login(client, STUDENT)
    upload = upload_pdf(client, student, routine_pdf(tmp_path, name, [CLASS]))
    detail = client.get(f"{API}/uploads/{upload['id']}", headers=student).json()
    rows = [{**r["fields"], "id": r["id"]} for r in detail["rows"]]
    client.patch(f"{API}/uploads/{upload['id']}/rows", headers=student, json={"rows": rows, "submit": True})
    return upload["id"]


@pytest.mark.parametrize("action", ["approve", "reject"])
def test_row_text_goes_with_the_review(client: TestClient, world: World, db: Session, tmp_path: Path, action: str) -> None:
    upload_id = submitted_upload(client, tmp_path)
    assert all(raw_texts(db))
    client.post(f"{API}/uploads/{upload_id}/review", headers=login(client, MODERATOR), json={"action": action})
    assert raw_texts(db) == [""]


def test_row_text_goes_with_auto_publish(client: TestClient, world: World, db: Session, tmp_path: Path) -> None:
    publish_class(client, tmp_path, world)
    student = login(client, STUDENT)
    upload = upload_pdf(client, student, routine_pdf(tmp_path, "again.pdf", [["Sunday", *CLASS[1:]]]))
    detail = client.get(f"{API}/uploads/{upload['id']}", headers=student).json()
    rows = [{**r["fields"], "id": r["id"]} for r in detail["rows"]]
    result = client.patch(f"{API}/uploads/{upload['id']}/rows", headers=student, json={"rows": rows, "submit": True}).json()
    assert result["status"] == "auto_published"
    assert raw_texts(db) == ["", ""]


def test_an_abandoned_upload_is_emptied_after_the_retention_time(
    client: TestClient, world: World, db: Session, settings: Settings, tmp_path: Path
) -> None:
    upload = upload_pdf(client, login(client, STUDENT), routine_pdf(tmp_path, "left.pdf", [CLASS]))
    purge_raw_files(db, settings)
    assert all(raw_texts(db))
    stored = db.get(Upload, upload["id"])
    assert stored is not None
    stored.created_at = utcnow() - timedelta(days=settings.raw_pdf_retention_days, minutes=1)
    stored.file_path = None  # even when the file itself is already gone
    db.commit()
    assert purge_raw_files(db, settings) == 1
    assert raw_texts(db) == [""]
    assert stored.status == UploadStatus.PARSED  # the class rows stay editable
    assert purge_raw_files(db, settings) == 0


def test_editing_rows_keeps_their_original_text_and_ids(client: TestClient, world: World, tmp_path: Path) -> None:
    """Row ids must survive a save: clients keep sending the ids they loaded first."""
    student = login(client, STUDENT)
    second = ["Mon", "10:00-11:30", "CSE102", "A", "102", ""]
    upload = upload_pdf(client, student, routine_pdf(tmp_path, "e.pdf", [CLASS, second]))
    loaded = client.get(f"{API}/uploads/{upload['id']}", headers=student).json()["rows"]
    edits = [{**r["fields"], "id": r["id"]} for r in reversed(loaded)]
    new_row = {"weekday": 2, "start": "09:00", "end": "10:00", "course_code": "CSE103", "room_text": "103"}
    for _ in range(2):  # the same ids twice, as after a refused submit
        response = client.patch(f"{API}/uploads/{upload['id']}/rows", headers=student, json={"rows": [*edits, new_row]})
    saved = response.json()["rows"]
    assert [r["id"] for r in saved[:2]] == [r["id"] for r in reversed(loaded)]
    assert [r["raw_text"] for r in saved] == [loaded[1]["raw_text"], loaded[0]["raw_text"], ""]


def test_row_ids_of_another_upload_are_ignored(client: TestClient, world: World, tmp_path: Path) -> None:
    student = login(client, STUDENT)
    first = upload_pdf(client, student, routine_pdf(tmp_path, "x.pdf", [CLASS]))
    foreign_id = client.get(f"{API}/uploads/{first['id']}", headers=student).json()["rows"][0]["id"]
    manual = client.post(f"{API}/uploads/manual", headers=student, json={"department": "CSE", "section_label": "A"}).json()
    row = {"id": foreign_id, "weekday": 6, "start": "08:30", "end": "10:00", "course_code": "CSE101", "room_text": "101"}
    client.patch(f"{API}/uploads/{manual['id']}/rows", headers=student, json={"rows": [row, row]})
    mine, other = (client.get(f"{API}/uploads/{i}", headers=student).json()["rows"] for i in (manual["id"], first["id"]))
    assert [r["raw_text"] for r in mine] == ["", ""]
    assert [r["id"] for r in other] == [foreign_id]


# ------------------------------------------------------------------ what is read from the PDF


def test_columns_the_parser_does_not_know_are_never_kept(tmp_path: Path) -> None:
    header = ["Day", "Time", "Course Code", "Section", "Room", "Teacher", "Class Rep", "Phone"]
    path = make_table_pdf(tmp_path / "rep.pdf", [header, [*CLASS[:5], "MKH", "Rahim Uddin", "01712 345678"]])
    [row] = parse_routine_pdf(path, max_pages=5)
    assert row.raw_text == "Sun | 08:30-10:00 | CSE101 | A | 101 | MKH"


@pytest.mark.parametrize("secret", ["21-45678-1", "2145678", "221-15-4567", "201-35-3021", "01712345678"])
def test_student_numbers_are_removed(secret: str) -> None:
    assert secret not in scrub_personal_data(f"CSE101 {secret} R-301")


def test_class_details_are_not_mistaken_for_student_numbers() -> None:
    text = "Sun | 08:30-10:00 | CSE 1101 | 55 A | AB1-301 | 2026-12-06"
    assert scrub_personal_data(text) == text
