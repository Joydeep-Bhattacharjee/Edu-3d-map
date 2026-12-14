"""Load a real campus from a file: its buildings, their models, and the rooms known so far.

    python -m app.load_campus data/edu_main.json

Placeholder buildings on that campus go first. Safe to run again after the file changes: buildings
and rooms are matched by code, and nothing that routines may point at is deleted.
"""

from __future__ import annotations

import argparse
import logging
from pathlib import Path

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db import Base, make_engine, make_session_factory
from app.models import Building, Campus, Floor, Room
from app.schemas import CampusSite, Code, FloorCount, FootprintIn, ModelUrl, Name, ShortText, Slug
from app.services import campus_data as service

logger = logging.getLogger(__name__)


class RoomSpec(BaseModel):
    level: int
    code: Code
    type: Code = "classroom"
    capacity: int | None = None


class BuildingSpec(BaseModel):
    code: Code
    name: Name
    model_url: ModelUrl | None = None
    footprint: FootprintIn | None = None
    departments: list[Code] = []
    floors: FloorCount = 1
    rooms: list[RoomSpec] = []


class CampusSpec(BaseModel):
    slug: Slug
    name: Name
    calendar: ShortText = "default"
    site: CampusSite | None = None
    buildings: list[BuildingSpec]


def _campus(db: Session, spec: CampusSpec) -> Campus:
    campus = db.scalars(select(Campus).where(Campus.slug == spec.slug)).first()
    if campus is None:
        campus = Campus(slug=spec.slug)
        db.add(campus)
    for building in [b for b in campus.buildings if b.is_placeholder]:
        campus.buildings.remove(building)  # its rooms and their made-up classes go with it
    campus.name = spec.name
    campus.calendar = spec.calendar
    campus.site = spec.site.model_dump() if spec.site else None
    db.flush()
    return campus


def _building(db: Session, campus: Campus, spec: BuildingSpec) -> None:
    building = next((b for b in campus.buildings if b.code == spec.code), None)
    if building is None:
        building = Building(code=spec.code, name=spec.name)
        campus.buildings.append(building)
    building.name = spec.name
    building.model_url = spec.model_url
    building.footprint = spec.footprint.model_dump() if spec.footprint else None
    service.set_departments(building, spec.departments)
    levels = {f.level for f in building.floors}
    building.floors.extend(
        Floor(level=level, name="Ground" if level == 0 else None) for level in range(spec.floors) if level not in levels
    )
    db.flush()
    floors = {f.level: f for f in building.floors}
    known = {r.code for f in building.floors for r in f.rooms}
    for room in spec.rooms:
        if room.code in known:
            continue
        if room.level not in floors:
            raise ValueError(f"Room {room.code} is on level {room.level}, which {spec.code} does not have")
        floors[room.level].rooms.append(
            Room(
                building_id=building.id,
                code=room.code,
                type=room.type,
                capacity=room.capacity,
                mesh_name=service.mesh_key(campus.slug, spec.code, f"F{room.level}", f"R{room.code}"),
            )
        )
    db.flush()


def load_campus(db: Session, spec: CampusSpec) -> Campus:
    campus = _campus(db, spec)
    for building in spec.buildings:
        _building(db, campus, building)
    db.commit()
    return campus


def main() -> None:
    logging.basicConfig(level=logging.INFO)
    parser = argparse.ArgumentParser(description="Load a campus file")
    parser.add_argument("file", type=Path)
    args = parser.parse_args()
    spec = CampusSpec.model_validate_json(args.file.read_text(encoding="utf-8"))
    settings = get_settings()
    engine = make_engine(settings.database_url, pool=settings.database_pool)
    if settings.auth_mode == "dev":
        Base.metadata.create_all(engine)  # production is migrated with Alembic
    with make_session_factory(engine)() as db:
        load_campus(db, spec)
    engine.dispose()
    logger.info("Loaded %s: %s buildings", spec.name, len(spec.buildings))


if __name__ == "__main__":
    main()
