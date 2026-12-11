"""Map free-form room text to a known room (PRD F3 step 4). Aliases are scoped by campus.

Lookup order:
1. Explicit aliases from the room_alias table (admin-managed).
2. The room code itself ("301", "R-301", "Room 301") or building code plus room code
   ("AB1-301", "AB1 301", "301 (AB1)").

Text can fit several rooms: two buildings both have a 303. The section's department may
settle it (a CSE class is in a building CSE uses); if not, the choices go back to the person.
"""

from __future__ import annotations

import re
from collections import defaultdict
from collections.abc import Iterable, Sequence

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Building, BuildingDepartment, Room, RoomAlias

_NON_ALNUM = re.compile(r"[^A-Z0-9]")
_ROOM_PREFIX = re.compile(r"^(?:ROOM|RM|R)(?=\d)")


def normalize_alias(text: str) -> str:
    compact = _NON_ALNUM.sub("", text.upper())
    return _ROOM_PREFIX.sub("", compact)


class RoomResolver:
    """Loads every room and alias of the given campuses once, then resolves in memory."""

    def __init__(self, db: Session, campus_ids: Iterable[int]) -> None:
        ids = list(campus_ids)
        self._explicit: dict[str, set[int]] = defaultdict(set)
        self._derived: dict[str, set[int]] = defaultdict(set)
        self._labels: dict[int, str] = {}
        self._departments: dict[int, set[str]] = {}
        self.building_codes: set[str] = set()

        by_building: dict[int, set[str]] = defaultdict(set)
        for building_id, department in db.execute(
            select(BuildingDepartment.building_id, BuildingDepartment.department)
            .join(Building, Building.id == BuildingDepartment.building_id)
            .where(Building.campus_id.in_(ids))
        ):
            by_building[building_id].add(department)

        rooms = db.execute(
            select(Room.id, Room.code, Building.id, Building.code)
            .join(Building, Building.id == Room.building_id)
            .where(Building.campus_id.in_(ids))
        ).all()
        for room_id, room_code, building_id, building_code in rooms:
            self.building_codes.add(building_code)
            self._labels[room_id] = f"{building_code}-{room_code}"
            self._departments[room_id] = by_building[building_id]
            self._derived[normalize_alias(room_code)].add(room_id)
            self._derived[normalize_alias(f"{building_code}{room_code}")].add(room_id)
            self._derived[normalize_alias(f"{room_code}{building_code}")].add(room_id)

        aliases = db.execute(
            select(RoomAlias.alias, RoomAlias.room_id).where(RoomAlias.campus_id.in_(ids))
        ).all()
        for alias, room_id in aliases:
            self._explicit[alias].add(room_id)

    def candidates(self, text: str | None) -> list[int]:
        """Every room the text can mean, in a stable order."""
        key = normalize_alias(text or "")
        return sorted(self._explicit.get(key) or self._derived.get(key) or ()) if key else []

    def resolve(self, text: str | None) -> int | None:
        """The room the text names, if it can only be one."""
        matches = self.candidates(text)
        return matches[0] if len(matches) == 1 else None

    def used_by(self, room_ids: Sequence[int], department: str | None) -> list[int]:
        """The rooms in buildings this department uses. A building that lists no departments
        is open to all of them."""
        return [r for r in room_ids if not self._departments[r] or department in self._departments[r]]

    def knows(self, room_id: int) -> bool:
        return room_id in self._labels

    def label(self, room_id: int) -> str:
        return self._labels[room_id]
