"""PRD section 0: made-up campus data must be labelled, so it never passes for the real campus."""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import Settings
from app.db import Base, make_engine, make_session_factory
from app.models import Building, Campus
from app.seed import seed, seed_database
from tests.conftest import ADMIN, World, login


def listed_buildings(client: TestClient) -> list[dict]:
    return [b for campus in client.get("/api/v1/campuses").json() for b in campus["buildings"]]


def test_every_seeded_building_is_labelled(client: TestClient, db: Session, settings: Settings) -> None:
    seed(db, settings)

    buildings = listed_buildings(client)

    assert buildings
    assert all(b["is_placeholder"] for b in buildings)
    assert all(b["name"].startswith("Placeholder building") for b in buildings)


def test_a_real_campus_does_not_share_the_made_up_semester(client: TestClient, db: Session, settings: Settings) -> None:
    """Semesters and sections belong to a calendar, which has no placeholder label of its own."""
    seed(db, settings)
    admin = login(client, ADMIN)
    made = client.post("/api/v1/admin/campuses", json={"slug": "real", "name": "Real Campus"}, headers=admin)
    assert made.status_code == 201, made.text

    day = {"date": "2026-12-07"}
    assert client.get("/api/v1/sections", params={"campus": "main", **day}).json()["sections"]
    real = client.get("/api/v1/sections", params={"campus": "real", **day}).json()
    assert real == {"semester": None, "sections": []}


def test_a_building_added_by_an_admin_is_not_a_placeholder(client: TestClient, world: World) -> None:
    body = {"campus_id": world.campus_id, "code": "SB", "name": "Science Building", "floors": 2}
    created = client.post("/api/v1/admin/buildings", json=body, headers=login(client, ADMIN))
    assert created.status_code == 201, created.text

    assert {b["code"]: b["is_placeholder"] for b in listed_buildings(client)} == {"AB1": False, "SB": False}


def test_renaming_a_placeholder_does_not_take_its_label_off(client: TestClient, db: Session, world: World) -> None:
    """Its rooms and classes would still be made up."""
    building = db.get(Building, world.building_id)
    assert building is not None
    building.is_placeholder = True
    db.commit()

    response = client.patch(
        f"/api/v1/admin/buildings/{world.building_id}",
        json={"name": "Science Building", "is_placeholder": False},
        headers=login(client, ADMIN),
    )

    assert response.status_code == 200, response.text
    assert response.json()["is_placeholder"] is True


def dev_settings(path: Path) -> Settings:
    return Settings(database_url=f"sqlite:///{path.as_posix()}", auth_mode="dev")


def production_settings(path: Path) -> Settings:
    return Settings(
        database_url=f"sqlite:///{path.as_posix()}",
        auth_mode="supabase",
        jwt_secret="x" * 40,
        jwt_issuer="https://example.supabase.co/auth/v1",
        allowed_email_domains=["example.edu"],
    )


def campus_names(settings: Settings) -> list[str]:
    engine = make_engine(settings.database_url)
    with make_session_factory(engine)() as db:
        names = list(db.scalars(select(Campus.name).order_by(Campus.id)))
    engine.dispose()
    return names


def add_real_campus(settings: Settings) -> None:
    engine = make_engine(settings.database_url)
    Base.metadata.create_all(engine)
    with make_session_factory(engine)() as db:
        db.add(Campus(slug="real", name="Real Campus"))
        db.commit()
    engine.dispose()


def test_seeding_a_production_database_is_refused(tmp_path: Path) -> None:
    """--reset drops every table: with production settings it would wipe the real campus."""
    settings = production_settings(tmp_path / "production.db")
    add_real_campus(settings)

    with pytest.raises(SystemExit, match="CT_AUTH_MODE=dev"):
        seed_database(settings, reset=True)

    assert campus_names(settings) == ["Real Campus"]


def test_seeding_over_existing_data_needs_reset(tmp_path: Path) -> None:
    settings = dev_settings(tmp_path / "dev.db")
    add_real_campus(settings)

    with pytest.raises(SystemExit, match="--reset"):
        seed_database(settings, reset=False)
    assert campus_names(settings) == ["Real Campus"]

    seed_database(settings, reset=True)
    assert campus_names(settings) == ["Main Campus", "Novus Campus"]
