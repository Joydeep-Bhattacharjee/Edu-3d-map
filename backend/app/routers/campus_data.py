"""Admin endpoints for campus data (PRD F5): campuses, buildings, rooms and room aliases."""

from __future__ import annotations

import re
from typing import Annotated

from fastapi import APIRouter, Query, Response
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.deps import AdminDep, DbDep
from app.errors import AppError, not_found
from app.models import Building, BuildingDepartment, Campus, Floor, Room, RoomAlias
from app.schemas import (
    AliasIn,
    AliasOut,
    BuildingIn,
    BuildingOut,
    BuildingPatch,
    CampusIn,
    CampusOut,
    CampusPatch,
    RoomIn,
    RoomOut,
    RoomPatch,
)
from app.services import audit
from app.services import campus_data as service
from app.services.room_resolver import normalize_alias

router = APIRouter(prefix="/admin", tags=["admin"])


def mesh_key(*parts: str) -> str:
    return "_".join(re.sub(r"[^A-Z0-9]", "", p.upper()) for p in parts)


# ------------------------------------------------------------------ campuses and buildings


@router.post("/campuses", response_model=CampusOut, status_code=201)
def create_campus(body: CampusIn, db: DbDep, admin: AdminDep) -> Campus:
    campus = Campus(slug=body.slug, name=body.name, calendar=body.calendar)
    db.add(campus)
    try:
        db.flush()
    except IntegrityError as exc:
        raise AppError(409, "duplicate", "A campus with this short name already exists") from exc
    audit.record(db, admin, "campus.create", f"campus:{campus.id}", {"slug": campus.slug})
    db.commit()
    return campus


@router.patch("/campuses/{campus_id}", response_model=CampusOut)
def update_campus(campus_id: int, body: CampusPatch, db: DbDep, admin: AdminDep) -> Campus:
    campus = db.get(Campus, campus_id)
    if campus is None:
        raise not_found("Campus")
    if body.calendar is not None and body.calendar != campus.calendar:
        service.ensure_calendar_unused(db, campus)
    changes = body.model_dump(exclude_unset=True)
    for field, value in changes.items():
        setattr(campus, field, value)
    audit.record(db, admin, "campus.update", f"campus:{campus.id}", {"fields": sorted(changes)})
    db.commit()
    return campus


@router.post("/buildings", status_code=201)
def create_building(body: BuildingIn, db: DbDep, admin: AdminDep) -> dict[str, int]:
    if db.get(Campus, body.campus_id) is None:
        raise not_found("Campus")
    building = Building(
        campus_id=body.campus_id,
        code=body.code.upper(),
        name=body.name,
        model_url=body.model_url,
        footprint=body.footprint.model_dump() if body.footprint else None,
        departments=[BuildingDepartment(department=d) for d in service.department_codes(body.departments)],
        floors=[Floor(level=level) for level in range(body.floors)],
    )
    db.add(building)
    try:
        db.flush()
    except IntegrityError as exc:
        raise AppError(409, "duplicate", "A building with this code already exists") from exc
    audit.record(db, admin, "building.create", f"building:{building.id}")
    db.commit()
    return {"id": building.id}


@router.patch("/buildings/{building_id}", response_model=BuildingOut)
def update_building(building_id: int, body: BuildingPatch, db: DbDep, admin: AdminDep) -> Building:
    building = db.get(Building, building_id)
    if building is None:
        raise not_found("Building")
    changes = body.model_dump(exclude_unset=True)
    for field in ("name", "model_url", "footprint"):
        if field in changes:
            setattr(building, field, changes[field])
    if body.departments is not None:
        service.set_departments(building, body.departments)
    if body.floors is not None:
        service.add_floors(building, body.floors)
    audit.record(db, admin, "building.update", f"building:{building.id}", {"fields": sorted(changes)})
    db.commit()
    return building


# ------------------------------------------------------------------ rooms and aliases


@router.post("/rooms", response_model=RoomOut, status_code=201)
def create_room(body: RoomIn, db: DbDep, admin: AdminDep) -> Room:
    floor = db.get(Floor, body.floor_id)
    if floor is None:
        raise not_found("Floor")
    building = floor.building
    room = Room(
        floor_id=floor.id,
        building_id=building.id,
        code=body.code.upper(),
        type=body.type,
        capacity=body.capacity,
        mesh_name=body.mesh_name
        or mesh_key(building.campus.slug, building.code, f"F{floor.level}", f"R{body.code}"),
        layout=body.layout.model_dump() if body.layout else None,
    )
    db.add(room)
    try:
        db.flush()
    except IntegrityError as exc:
        raise AppError(409, "duplicate", "Room code or mesh name already used in this building") from exc
    audit.record(db, admin, "room.create", f"room:{room.id}")
    db.commit()
    return room


@router.patch("/rooms/{room_id}", response_model=RoomOut)
def update_room(room_id: int, body: RoomPatch, db: DbDep, admin: AdminDep) -> Room:
    room = db.get(Room, room_id)
    if room is None:
        raise not_found("Room")
    changes = body.model_dump(exclude_unset=True)
    for field, value in changes.items():
        setattr(room, field, value.upper() if field == "code" and value else value)
    try:
        db.flush()
    except IntegrityError as exc:
        raise AppError(409, "duplicate", "Room code or mesh name already used in this building") from exc
    audit.record(db, admin, "room.update", f"room:{room.id}", {"fields": sorted(changes)})
    db.commit()
    return room


@router.delete("/rooms/{room_id}", status_code=204)
def delete_room(room_id: int, db: DbDep, admin: AdminDep) -> Response:
    """For a room entered by mistake. A room with any history stays: rename it instead."""
    room = db.get(Room, room_id)
    if room is None:
        raise not_found("Room")
    service.ensure_room_unused(db, room.id)
    db.delete(room)  # its aliases go with it (foreign key cascade)
    audit.record(db, admin, "room.delete", f"room:{room_id}", {"code": room.code, "building": room.building_id})
    db.commit()
    return Response(status_code=204)


@router.get("/aliases", response_model=list[AliasOut])
def list_aliases(campus_id: int, db: DbDep, _admin: AdminDep) -> list[RoomAlias]:
    return list(db.scalars(select(RoomAlias).where(RoomAlias.campus_id == campus_id).order_by(RoomAlias.alias)))


@router.post("/aliases", response_model=AliasOut, status_code=201)
def add_alias(body: AliasIn, db: DbDep, admin: AdminDep) -> RoomAlias:
    room = db.get(Room, body.room_id)
    if room is None or room.building.campus_id != body.campus_id:
        raise AppError(422, "invalid_room", "That room is not on this campus")
    key = normalize_alias(body.alias)
    if not key:
        raise AppError(422, "invalid_alias", "The alias needs letters or digits")
    if db.get(RoomAlias, (body.campus_id, key)) is not None:
        raise AppError(409, "duplicate", "This alias already points to a room on this campus")
    alias = RoomAlias(campus_id=body.campus_id, alias=key, room_id=room.id)
    db.add(alias)
    audit.record(db, admin, "alias.add", f"room:{room.id}", {"alias": key})
    db.commit()
    return alias


@router.delete("/aliases", status_code=204)
def remove_alias(
    db: DbDep, admin: AdminDep, campus_id: int, alias: Annotated[str, Query(max_length=64)]
) -> Response:
    row = db.get(RoomAlias, (campus_id, normalize_alias(alias)))
    if row is None:
        raise not_found("Alias")
    db.delete(row)
    audit.record(db, admin, "alias.remove", f"room:{row.room_id}", {"alias": row.alias})
    db.commit()
    return Response(status_code=204)
