"""A real campus file replaces the made-up campus (PRD section 0)."""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.config import Settings
from app.load_campus import CampusSpec, load_campus
from app.schemas import CampusSite, TourStop
from app.seed import seed

EDU_FILE = Path(__file__).resolve().parent.parent / "data" / "edu_main.json"
NOVUS_PHOTOS = "/photos/edu/novus/"


def edu() -> CampusSpec:
    return CampusSpec.model_validate_json(EDU_FILE.read_text(encoding="utf-8"))


def campuses(client: TestClient) -> dict[str, dict]:
    return {c["slug"]: c for c in client.get("/api/v1/campuses").json()}


def test_the_real_campus_takes_the_place_of_the_made_up_one(client: TestClient, db: Session, settings: Settings) -> None:
    seed(db, settings)

    load_campus(db, edu())

    seen = campuses(client)
    assert [b["code"] for b in seen["main"]["buildings"]] == ["ACADEMIC", "ADMIN", "CAFETERIA", "NOVUS"]
    assert not any(b["is_placeholder"] for b in seen["main"]["buildings"])
    assert seen["main"]["site"]["model_url"] == "/models/edu/site.glb"
    assert seen["main"]["calendar"] == "default"  # not the made-up semester's
    assert all(b["is_placeholder"] for b in seen["novus"]["buildings"])  # still unknown


def test_its_rooms_are_unknown_until_a_routine_is_published(client: TestClient, db: Session, settings: Settings) -> None:
    seed(db, settings)
    load_campus(db, edu())

    answer = client.get("/api/v1/availability", params={"campus": "main", "at": "2026-12-13T10:30:00"}).json()

    assert [r["state"] for r in answer["rooms"]] == ["unknown"] * 5  # 204 on Main; 502, 601, 602 and 703 in Novus


def test_loading_again_adds_nothing_twice(client: TestClient, db: Session) -> None:
    load_campus(db, edu())
    first = campuses(client)

    load_campus(db, edu())

    assert campuses(client) == first


def test_the_photos_carry_the_owners_names(client: TestClient, db: Session) -> None:
    load_campus(db, edu())

    site = campuses(client)["main"]["site"]
    names = [stop["name"] for stop in site["tour"]]
    photos = [photo for stop in site["tour"] for photo in stop["photos"]]
    captions = {photo: text for stop in site["tour"] for photo, text in stop["captions"].items()}
    assert len(names) == len(set(names))  # the app tells stops apart by name
    assert len(photos) == len(set(photos))
    assert len([p for p in photos if not p.startswith(NOVUS_PHOTOS)]) == 72
    assert len([p for p in photos if p.startswith(NOVUS_PHOTOS)]) == 77
    assert {"Entrance", "Field", "Main stairs", "Lobby", "Prayer area", "Glass corridor", "Novus Library"} <= set(names)
    assert "EEE faculty room" in captions["/photos/edu/55.jpg"]
    assert "CSE faculty room" in captions["/photos/edu/48.jpg"]
    assert captions["/photos/edu/novus/104.jpg"] == "Novus Classroom 703"


def test_no_photo_of_a_wifi_notice_is_shown(client: TestClient, db: Session) -> None:
    load_campus(db, edu())

    photos = {photo for stop in campuses(client)["main"]["site"]["tour"] for photo in stop["photos"]}
    assert not photos & {f"{NOVUS_PHOTOS}{n}.jpg" for n in (33, 34, 56, 108)}


def test_a_caption_for_a_photo_the_stop_does_not_have_is_refused() -> None:
    stop = edu().site.tour[0].model_dump()

    with pytest.raises(ValueError, match="/photos/edu/999.jpg"):
        TourStop.model_validate({**stop, "captions": {"/photos/edu/999.jpg": "Nowhere"}})


def test_a_room_on_a_missing_floor_is_refused(db: Session) -> None:
    spec = edu()
    spec.buildings[0].rooms[0].level = 9

    with pytest.raises(ValueError, match="level 9"):
        load_campus(db, spec)


def test_one_can_walk_from_the_entrance(client: TestClient, db: Session) -> None:
    load_campus(db, edu())

    assert campuses(client)["main"]["site"]["walk"] == {"url": "/models/edu/walk.json", "start": "Entrance"}


def test_a_walk_from_a_place_that_is_not_on_the_tour_is_refused() -> None:
    site = edu().site.model_dump()

    with pytest.raises(ValueError, match="Moon"):
        CampusSite.model_validate({**site, "walk": {"url": "/models/edu/walk.json", "start": "Moon"}})


def test_a_campus_without_a_floor_plan_has_no_walk() -> None:
    site = edu().site.model_dump(exclude={"walk"})

    assert CampusSite.model_validate(site).walk is None
