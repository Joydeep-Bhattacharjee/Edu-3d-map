/** Shared links carry ids that may no longer exist: keep the selection inside the loaded campus. */
import type { Building, Campus } from "../api/types";

export interface Selection {
  buildingId: number | null;
  floorId: number | null;
  roomId: number | null;
}

const NOTHING: Selection = { buildingId: null, floorId: null, roomId: null };

/** The ground floor, even when a basement is listed first. */
export function defaultFloorId(building: Building): number | null {
  return (building.floors.find((f) => f.level === 0) ?? building.floors[0])?.id ?? null;
}

function selectionOfRoom(campus: Campus, roomId: number): Selection | null {
  for (const building of campus.buildings) {
    const floor = building.floors.find((f) => f.rooms.some((r) => r.id === roomId));
    if (floor) return { buildingId: building.id, floorId: floor.id, roomId };
  }
  return null;
}

/** The same object when it already fits the campus, so callers can skip the update. */
export function validSelection(campus: Campus, selection: Selection): Selection {
  const room = selection.roomId === null ? null : selectionOfRoom(campus, selection.roomId);
  const building = campus.buildings.find((b) => b.id === selection.buildingId);
  const floor = building?.floors.find((f) => f.id === selection.floorId);
  const valid =
    room ?? (building ? { buildingId: building.id, floorId: floor?.id ?? defaultFloorId(building), roomId: null } : NOTHING);
  const isSame =
    valid.buildingId === selection.buildingId && valid.floorId === selection.floorId && valid.roomId === selection.roomId;
  return isSame ? selection : valid;
}
