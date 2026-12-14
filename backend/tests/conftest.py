from __future__ import annotations

import os
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import date, time
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.platypus import SimpleDocTemplate, Table, TableStyle
from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session

from app.config import Settings
from app.domain import Role, SemesterStatus
from app.main import create_app
from app.models import Building, BuildingDepartment, Campus, Floor, Room, Section, Semester, User

ADMIN = "admin@example.edu"
MODERATOR = "moderator@example.edu"
STUDENT = "student@example.edu"
OTHER_STUDENT = "other@example.edu"

SUNDAY = date(2026, 12, 6)
MONDAY = date(2026, 12, 7)


@dataclass(frozen=True)
class World:
    campus_id: int
    building_id: int
    floor_id: int
    rooms: dict[str, int]
    semester_id: int
    sections: dict[str, int]


def configured_test_url() -> str:
    """CT_TEST_DATABASE_URL points tests at a real database (it is wiped!); default is in-memory SQLite."""
    return os.environ.get("CT_TEST_DATABASE_URL") or "sqlite://"


def reset_database(url: str) -> None:
    """Empty a non-SQLite test database so each test starts from nothing, including alembic_version."""
    if url.startswith("sqlite"):
        return
    engine = create_engine(url)
    try:
        with engine.begin() as connection:
            connection.execute(text("drop schema if exists public cascade"))
            connection.execute(text("create schema public"))
    finally:
        engine.dispose()


@pytest.fixture
def settings(tmp_path: Path) -> Iterator[Settings]:
    url = configured_test_url()
    reset_database(url)
    yield Settings(  # type: ignore[call-arg]
        _env_file=None,  # a developer's backend/.env (e.g. Supabase settings) must not leak into tests
        database_url=url,
        upload_dir=tmp_path / "uploads",
        auth_mode="dev",
        allow_dev_auth=True,  # CT_TEST_DATABASE_URL may be Postgres
        jwt_secret="test-secret-that-is-long-enough-for-hs256-signing",
        admin_emails=[ADMIN],
        allowed_email_domains=["example.edu"],
        uploads_per_hour=3,
        reports_per_hour=2,
        min_section_classes=1,  # one class is a routine in most tests; test_coverage_rules.py raises it
        # The purge thread would share the in-memory database's single connection
        # with the test thread; tests call purge_raw_files directly instead.
        raw_pdf_purge_interval_seconds=0,
    )
    reset_database(url)


@pytest.fixture
def app(settings: Settings) -> Iterator[FastAPI]:
    application = create_app(settings)
    yield application
    # Release pooled connections so the next test can drop the schema without waiting on locks.
    application.state.session_factory.kw["bind"].dispose()


@pytest.fixture
def client(app: FastAPI) -> Iterator[TestClient]:
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture
def db(app: FastAPI) -> Iterator[Session]:
    with app.state.session_factory() as session:
        yield session


@pytest.fixture
def world(db: Session) -> World:
    campus = Campus(slug="main", name="Main Campus", calendar="default")
    building = Building(campus=campus, code="AB1", name="Academic Building 1",
                        departments=[BuildingDepartment(department="CSE")])
    floor = Floor(building=building, level=0)
    rooms = [
        Room(floor=floor, building=building, code=code, mesh_name=f"MAIN_AB1_F0_R{code}")
        for code in ("101", "102", "103")
    ]
    semester = Semester(
        calendar="default", name="Fall 2026", starts_on=date(2026, 9, 1), ends_on=date(2026, 12, 31),
        status=SemesterStatus.ACTIVE, weekend_days="4,5", opens_at=time(8), closes_at=time(18),
    )
    db.add_all([campus, building, floor, *rooms, semester])
    db.flush()
    sections = {
        label: Section(semester_id=semester.id, department="CSE", batch="55", label=label, is_expected=True)
        for label in ("A", "B")
    }
    db.add_all(sections.values())
    db.add(User(email=MODERATOR, role=Role.MODERATOR))
    db.commit()
    return World(
        campus_id=campus.id,
        building_id=building.id,
        floor_id=floor.id,
        rooms={r.code: r.id for r in rooms},
        semester_id=semester.id,
        sections={k: s.id for k, s in sections.items()},
    )


def login(client: TestClient, email: str) -> dict[str, str]:
    response = client.post("/api/v1/auth/dev-login", json={"email": email})
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def make_table_pdf(path: Path, rows: list[list[str]], pages: int = 1) -> Path:
    doc = SimpleDocTemplate(str(path), pagesize=landscape(A4))
    style = TableStyle([("GRID", (0, 0), (-1, -1), 0.5, colors.black)])
    story = []
    for _ in range(pages):
        table = Table(rows)
        table.setStyle(style)
        story.append(table)
    doc.build(story)
    return path


ROUTINE_HEADER = ["Day", "Time", "Course Code", "Section", "Room", "Teacher"]
