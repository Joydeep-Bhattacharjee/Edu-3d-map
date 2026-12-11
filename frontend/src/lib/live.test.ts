import { describe, expect, test } from "vitest";

import { AVAILABILITY, status } from "../test/fixtures";
import { liveAvailability } from "./live";

const now = (time: string, date = "2026-12-06") => ({ date, time, isNow: true });

describe("liveAvailability", () => {
  test("returns the same object while every status still holds", () => {
    expect(liveAvailability(AVAILABILITY, now("10:45"))).toBe(AVAILABILITY);
  });

  test("drops a status the moment its end time is reached", () => {
    const live = liveAvailability(AVAILABILITY, now("11:30"));
    expect(live.rooms.map((r) => r.room_id)).toEqual([1, 3, 4, 5]); // room 2 was occupied until 11:30
    expect(live.counts).toEqual({ free: 2, probably_free: 1, occupied: 0, closed: 1, unknown: 0 });
  });

  test("never calls a room free after its free slot has ended", () => {
    const live = liveAvailability(AVAILABILITY, now("12:00"));
    expect(live.rooms.some((r) => r.room_id === 1)).toBe(false);
    expect(live.counts.free).toBe(1);
  });

  test("stops calling a room free two hours after the last sync, whatever its end time", () => {
    // Synced 10:30. A booking or makeup class may have been added since.
    const ids = (time: string) => liveAvailability(AVAILABILITY, now(time)).rooms.map((r) => r.room_id);
    expect(ids("12:29")).toEqual([3, 4, 5]);
    expect(ids("12:30")).toEqual([5]); // free and probably free go, closed stays
  });

  test("trusts nothing from another day", () => {
    const live = liveAvailability(AVAILABILITY, now("10:45", "2026-12-07"));
    expect(live.rooms).toEqual([]);
    expect(live.counts.free).toBe(0);
  });

  test("leaves a chosen day and time alone", () => {
    expect(liveAvailability(AVAILABILITY, { date: "2026-12-06", time: "23:00", isNow: false })).toBe(AVAILABILITY);
  });

  test("keeps an unknown status for the rest of the day", () => {
    const data = { ...AVAILABILITY, rooms: [status(4, "unknown")] };
    expect(liveAvailability(data, now("23:59")).rooms).toHaveLength(1);
  });
});
