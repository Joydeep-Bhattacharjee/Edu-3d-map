/**
 * Which cached statuses still hold (PRD 4: no data is never shown as free).
 *
 * In "now" mode a status is only true until its `until` time on the day it was computed.
 * Past that, the room is dropped from the answer and shows "Not loaded" until a fresh answer
 * arrives. That covers the seconds around a class change and a phone that is offline.
 * Free statuses also expire some time after the sync: a booking, makeup class or closure added
 * since then would not be in them, and `until` can be as late as closing time.
 */
import type { Availability, RoomState, RoomStatus } from "../api/types";
import { ROOM_STATES } from "../api/types";
import { isFreeLike } from "./status";
import type { CampusMoment } from "./time";
import { toMinutes } from "./time";

const FREE_TRUST_MINUTES = 120;

function countStates(rooms: readonly RoomStatus[]): Record<RoomState, number> {
  const entries = ROOM_STATES.map((state) => [state, rooms.filter((r) => r.state === state).length] as const);
  return Object.fromEntries(entries) as Record<RoomState, number>;
}

export function liveAvailability(data: Availability, view: CampusMoment & { isNow: boolean }): Availability {
  if (!view.isNow) return data;
  const [syncedOn, syncedTime = ""] = data.at.split("T"); // campus local, e.g. 2026-12-06T10:30:00+06:00
  const isFreeTrusted = toMinutes(view.time) - toMinutes(syncedTime.slice(0, 5)) < FREE_TRUST_MINUTES;
  const holds = (room: RoomStatus) =>
    (room.until === null || view.time < room.until) && (isFreeTrusted || !isFreeLike(room.state)); // "HH:MM" sorts by time
  const rooms = syncedOn === view.date ? data.rooms.filter(holds) : [];
  return rooms.length === data.rooms.length ? data : { ...data, rooms, counts: countStates(rooms) };
}
