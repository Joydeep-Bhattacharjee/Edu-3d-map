import type { Building, Campus, Floor, Room, RoomState, RoomStatus } from "../api/types";
import { freeMinutes } from "./status";

export interface RoomEntry {
  room: Room;
  floor: Floor;
  building: Building;
}

export interface RoomFilters {
  query: string;
  buildingId: number | null;
  level: number | null;
  states: RoomState[];
  type: string | null;
  minFreeMinutes: number;
}

export const EMPTY_FILTERS: RoomFilters = {
  query: "",
  buildingId: null,
  level: null,
  states: [],
  type: null,
  minFreeMinutes: 0,
};

const STATE_ORDER: Record<RoomState, number> = { free: 0, probably_free: 1, occupied: 2, closed: 3, unknown: 4 };

export function flattenCampus(campus: Campus): RoomEntry[] {
  return campus.buildings.flatMap((building) =>
    building.floors.flatMap((floor) => floor.rooms.map((room) => ({ room, floor, building }))),
  );
}

export function roomLabel(entry: RoomEntry): string {
  return `${entry.building.code}-${entry.room.code}`;
}

export function floorLabel(floor: Floor): string {
  return floor.name ?? `Floor ${floor.level}`;
}

/** Same rule as the API's alias normalizer: "R-301", "Room 301" and "301" all match room 301. */
export function normalizeRoomQuery(text: string): string {
  return text.toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^(?:ROOM|RM|R)(?=\d)/, "");
}

export function matchesQuery(entry: RoomEntry, query: string): boolean {
  const key = normalizeRoomQuery(query);
  if (!key) return true;
  const code = normalizeRoomQuery(entry.room.code);
  const qualified = normalizeRoomQuery(entry.building.code + entry.room.code);
  return (
    code.startsWith(key) ||
    qualified.startsWith(key) ||
    entry.building.name.toUpperCase().includes(query.trim().toUpperCase())
  );
}

export function searchRooms(entries: readonly RoomEntry[], query: string, limit = 8): RoomEntry[] {
  if (!normalizeRoomQuery(query)) return [];
  return entries.filter((e) => matchesQuery(e, query)).slice(0, limit);
}

export function filterRooms(
  entries: readonly RoomEntry[],
  statuses: ReadonlyMap<number, RoomStatus>,
  filters: RoomFilters,
  nowTime: string,
): RoomEntry[] {
  const filtered = entries.filter((entry) => {
    const status = statuses.get(entry.room.id);
    if (filters.buildingId !== null && entry.building.id !== filters.buildingId) return false;
    if (filters.level !== null && entry.floor.level !== filters.level) return false;
    if (filters.type && entry.room.type !== filters.type) return false;
    if (filters.states.length && (!status || !filters.states.includes(status.state))) return false;
    if (filters.minFreeMinutes > 0) {
      const minutes = status ? freeMinutes(status, nowTime) : null;
      if (minutes === null || minutes < filters.minFreeMinutes) return false;
    }
    return matchesQuery(entry, filters.query);
  });
  return [...filtered].sort((a, b) => compareEntries(a, b, statuses, nowTime));
}

function compareEntries(
  a: RoomEntry,
  b: RoomEntry,
  statuses: ReadonlyMap<number, RoomStatus>,
  nowTime: string,
): number {
  const sa = statuses.get(a.room.id);
  const sb = statuses.get(b.room.id);
  const byState = STATE_ORDER[sa?.state ?? "unknown"] - STATE_ORDER[sb?.state ?? "unknown"];
  if (byState !== 0) return byState;
  const fa = sa ? (freeMinutes(sa, nowTime) ?? 0) : 0;
  const fb = sb ? (freeMinutes(sb, nowTime) ?? 0) : 0;
  if (fa !== fb) return fb - fa; // longest free first
  return roomLabel(a).localeCompare(roomLabel(b), undefined, { numeric: true });
}

export function roomTypes(entries: readonly RoomEntry[]): string[] {
  return [...new Set(entries.map((e) => e.room.type))].sort();
}

/** room id → "AB1-301" across every campus, for upload and moderation screens. */
export function roomLabelMap(campuses: readonly Campus[] | undefined): Map<number, string> {
  return new Map((campuses ?? []).flatMap(flattenCampus).map((e) => [e.room.id, roomLabel(e)]));
}

export function statusMap(rooms: readonly RoomStatus[] | undefined): Map<number, RoomStatus> {
  return new Map((rooms ?? []).map((r) => [r.room_id, r]));
}
