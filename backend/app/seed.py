"""Seed PLACEHOLDER data so the app runs end to end before real campus data arrives.

Every building, room, section and class here is invented, so every building is marked
is_placeholder and the web app labels it (PRD 0). Never give one the name of a real building.
Replace them with the real room list, floor plans and master routine (docs/needed-from-owner.md).

    python -m app.seed --reset
"""

from __future__ import annotations

import argparse
import logging
import random
from dataclasses import dataclass
from datetime import date, time

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.db import Base, make_engine, make_session_factory
from app.domain import OverrideKind, Role, SemesterStatus, SessionSource, SessionStatus
from app.models import (
    Building,
    BuildingDepartment,
    Campus,
    ClassSession,
    Floor,
    Holiday,
    Override,
    Room,
    RoomAlias,
    Section,
    Semester,
    SessionSection,
    User,
)
from app.services.availability import today

logger = logging.getLogger(__name__)

SLOTS = [
    (time(8, 30), time(10, 0)),
    (time(10, 0), time(11, 30)),
    (time(11, 30), time(13, 0)),
    (time(13, 30), time(15, 0)),
    (time(15, 0), time(16, 30)),
    (time(16, 30), time(18, 0)),
]
TEACHING_DAYS = [6, 0, 1, 2, 3]  # Sun..Thu; Fri and Sat are the weekend
ROOM_WIDTH, ROOM_DEPTH, CORRIDOR = 7.0, 6.0, 4.0
# Not "default": a real campus added next to this data must not get the made-up semester and sections.
CALENDAR = "placeholder"


@dataclass(frozen=True)
class BuildingSpec:
    campus: str
    code: str
    name: str
    floors: int
    rooms_per_side: int
    x: float
    z: float
    rotation: float
    departments: tuple[str, ...]


BUILDINGS = [
    BuildingSpec("main", "PH1", "Placeholder building 1", 6, 6, -28.0, 0.0, 0.0, ("CSE", "EEE")),
    BuildingSpec("main", "PH2", "Placeholder building 2", 4, 4, 24.0, -6.0, 90.0, ("BBA", "ENG")),
    BuildingSpec("novus", "PH3", "Placeholder building 3", 5, 5, 0.0, 0.0, 0.0, ("ARCH", "PHAR")),
]

# department -> (batches, sections per batch, how many sections publish a routine)
SECTIONS = {
    "CSE": (("55", "56", "57", "58"), ("A", "B", "C"), 12),
    "EEE": (("31", "32"), ("A", "B"), 4),
    "BBA": (("40", "41", "42"), ("A", "B"), 4),
    "ENG": (("20", "21"), ("A",), 1),
    "ARCH": (("12", "13"), ("A",), 1),
    "PHAR": (("8", "9"), ("A",), 1),
}


def _room_layouts(spec: BuildingSpec) -> list[dict[str, float]]:
    width = spec.rooms_per_side * ROOM_WIDTH
    layouts = []
    for side in (-1, 1):
        for i in range(spec.rooms_per_side):
            layouts.append(
                {
                    "x": -width / 2 + ROOM_WIDTH * (i + 0.5),
                    "z": side * (CORRIDOR / 2 + ROOM_DEPTH / 2),
                    "w": ROOM_WIDTH - 0.3,
                    "d": ROOM_DEPTH - 0.3,
                }
            )
    return layouts


def _seed_campuses(db: Session) -> dict[str, list[Room]]:
    campuses = {
        "main": Campus(slug="main", name="Main Campus", calendar=CALENDAR),
        "novus": Campus(slug="novus", name="Novus Campus", calendar=CALENDAR),
    }
    db.add_all(campuses.values())
    db.flush()
    rooms_by_dept: dict[str, list[Room]] = {}
    for spec in BUILDINGS:
        layouts = _room_layouts(spec)
        building = Building(
            campus_id=campuses[spec.campus].id,
            code=spec.code,
            name=spec.name,
            is_placeholder=True,
            footprint={
                "x": spec.x,
                "z": spec.z,
                "w": spec.rooms_per_side * ROOM_WIDTH + 2,
                "d": 2 * ROOM_DEPTH + CORRIDOR + 2,
                "rotation": spec.rotation,
            },
            departments=[BuildingDepartment(department=d) for d in spec.departments],
        )
        db.add(building)
        db.flush()
        rooms: list[Room] = []
        for level in range(spec.floors):
            floor = Floor(building_id=building.id, level=level, name="Ground" if level == 0 else None)
            db.add(floor)
            db.flush()
            for index, layout in enumerate(layouts):
                code = f"{level + 1}{index + 1:02d}"
                kind = "lab" if index == 0 else "seminar" if index == len(layouts) - 1 else "classroom"
                room = Room(
                    floor_id=floor.id,
                    building_id=building.id,
                    code=code,
                    type=kind,
                    capacity={"lab": 30, "seminar": 80}.get(kind, 45),
                    mesh_name=f"{spec.campus.upper()}_{spec.code}_F{level}_R{code}",
                    layout=layout,
                )
                db.add(room)
                rooms.append(room)
        db.flush()
        # Example alias: the routine writes "Lab-1" for the first building's ground-floor lab.
        if spec is BUILDINGS[0]:
            db.add(RoomAlias(campus_id=building.campus_id, alias="LAB1", room_id=rooms[0].id))
        for dept in spec.departments:
            rooms_by_dept[dept] = [r for r in rooms if r.type != "seminar"]
    return rooms_by_dept


def _seed_semesters(db: Session) -> Semester:
    fall = Semester(
        calendar=CALENDAR,
        name="Fall 2026",
        starts_on=date(2026, 9, 1),
        ends_on=date(2026, 12, 31),
        status=SemesterStatus.ACTIVE,
        weekend_days="4,5",
        opens_at=time(8, 0),
        closes_at=time(18, 0),
        holidays=[Holiday(on_date=date(2026, 12, 16), name="Victory Day")],
    )
    spring = Semester(
        calendar=CALENDAR,
        name="Spring 2027",
        starts_on=date(2027, 1, 15),
        ends_on=date(2027, 5, 15),
        status=SemesterStatus.DRAFT,
    )
    db.add_all([fall, spring])
    db.flush()
    return fall


def _seed_routine(db: Session, semester: Semester, rooms_by_dept: dict[str, list[Room]]) -> list[ClassSession]:
    rng = random.Random(42)
    busy: set[tuple[int, int, int]] = set()  # (room, weekday, slot)
    sessions: list[ClassSession] = []
    for dept, (batches, labels, publishing) in SECTIONS.items():
        sections = [
            Section(semester_id=semester.id, department=dept, batch=b, label=l, is_expected=True)
            for b in batches
            for l in labels
        ]
        db.add_all(sections)
        db.flush()
        for number, section in enumerate(sections[:publishing]):
            student_busy: set[tuple[int, int]] = set()
            for course in range(5):
                code = f"{dept}{300 + number * 10 + course}"
                for _meeting in range(2):
                    for _attempt in range(40):
                        weekday, slot = rng.choice(TEACHING_DAYS), rng.randrange(len(SLOTS))
                        room = rng.choice(rooms_by_dept[dept])
                        if (room.id, weekday, slot) in busy or (weekday, slot) in student_busy:
                            continue
                        busy.add((room.id, weekday, slot))
                        student_busy.add((weekday, slot))
                        session = ClassSession(
                            semester_id=semester.id,
                            room_id=room.id,
                            weekday=weekday,
                            start_time=SLOTS[slot][0],
                            end_time=SLOTS[slot][1],
                            course_code=code,
                            teacher=rng.choice(["MKH", "SRB", "TAN", "NHA", "RIS", "FZK"]),
                            status=SessionStatus.PUBLISHED,
                            source=SessionSource.UPLOAD,
                            confirmations=rng.randint(1, 4),
                        )
                        db.add(session)
                        db.flush()
                        db.add(SessionSection(session_id=session.id, section_id=section.id))
                        sessions.append(session)
                        break
    return sessions


def _seed_today_overrides(db: Session, sessions: list[ClassSession], rooms: list[Room], today: date) -> None:
    todays = [s for s in sessions if s.weekday == today.weekday()]
    if todays:
        db.add(Override(room_id=todays[0].room_id, session_id=todays[0].id, on_date=today,
                        kind=OverrideKind.CANCELLATION, note="Teacher on leave (demo)"))
    db.add(Override(room_id=rooms[1].id, on_date=today, kind=OverrideKind.MAKEUP,
                    start_time=time(13, 30), end_time=time(15, 0), course_code="CSE399",
                    note="Makeup class (demo)"))
    db.add(Override(room_id=rooms[2].id, on_date=today, kind=OverrideKind.CLOSURE,
                    note="Projector maintenance (demo)"))


def seed(db: Session, settings: Settings) -> None:
    rooms_by_dept = _seed_campuses(db)
    semester = _seed_semesters(db)
    sessions = _seed_routine(db, semester, rooms_by_dept)
    _seed_today_overrides(db, sessions, rooms_by_dept["CSE"], today(settings))
    db.add_all(
        [
            User(email="admin@example.edu", role=Role.ADMIN),
            User(email="moderator@example.edu", role=Role.MODERATOR),
        ]
    )
    db.commit()


def seed_database(settings: Settings, *, reset: bool) -> None:
    if settings.auth_mode != "dev":
        # Real students must never see made-up rooms, and --reset would drop the real ones.
        raise SystemExit("Placeholder data is for development only. Set CT_AUTH_MODE=dev to seed it.")
    engine = make_engine(settings.database_url, pool=settings.database_pool)
    try:
        if reset:
            Base.metadata.drop_all(engine)
        Base.metadata.create_all(engine)
        with make_session_factory(engine)() as db:
            if db.scalar(select(Campus.id)) is not None:
                raise SystemExit("Database already has data. Run with --reset to replace it.")
            seed(db, settings)
    finally:
        engine.dispose()


def main() -> None:
    logging.basicConfig(level=logging.INFO)
    parser = argparse.ArgumentParser(description="Seed placeholder Campus Twin data")
    parser.add_argument("--reset", action="store_true", help="drop all tables first")
    args = parser.parse_args()
    seed_database(get_settings(), reset=args.reset)
    logger.info("Seeded placeholder campuses, rooms and the Fall 2026 routine")


if __name__ == "__main__":
    main()
