import { describe, expect, test } from "vitest";

import { CAMPUS, STATUSES } from "../test/fixtures";
import {
  EMPTY_FILTERS,
  filterRooms,
  flattenCampus,
  floorLabel,
  matchesQuery,
  normalizeRoomQuery,
  roomLabel,
  roomLabelMap,
  roomTypes,
  searchRooms,
  statusMap,
} from "./rooms";

const entries = flattenCampus(CAMPUS);
const statuses = statusMap(STATUSES);
const labels = (list: ReturnType<typeof flattenCampus>) => list.map(roomLabel);

describe("room lookup", () => {
  test("flattens every room with its floor and building", () => {
    expect(labels(entries)).toEqual(["AB1-101", "AB1-102", "AB1-201", "AB1-202", "AB2-301"]);
  });

  test("normalizes room text the same way as the API", () => {
    expect(normalizeRoomQuery("Room 301")).toBe("301");
    expect(normalizeRoomQuery("r-301")).toBe("301");
    expect(normalizeRoomQuery("RM12")).toBe("12");
    expect(normalizeRoomQuery("AB1-301")).toBe("AB1301");
    expect(normalizeRoomQuery("  ")).toBe("");
  });

  test("matches by code, building plus code, or building name", () => {
    const [first] = entries;
    if (!first) throw new Error("fixture");
    expect(matchesQuery(first, "101")).toBe(true);
    expect(matchesQuery(first, "ab1-10")).toBe(true);
    expect(matchesQuery(first, "academic")).toBe(true);
    expect(matchesQuery(first, "999")).toBe(false);
    expect(matchesQuery(first, "")).toBe(true);
  });

  test("search needs a query and respects the limit", () => {
    expect(searchRooms(entries, "")).toEqual([]);
    expect(labels(searchRooms(entries, "20"))).toEqual(["AB1-201", "AB1-202"]);
    expect(searchRooms(entries, "20", 1)).toHaveLength(1);
  });

  test("labels floors and builds a room label map", () => {
    expect(floorLabel({ id: 1, level: 3, name: null, rooms: [] })).toBe("Floor 3");
    expect(floorLabel({ id: 1, level: 0, name: "Ground floor", rooms: [] })).toBe("Ground floor");
    expect(roomLabelMap([CAMPUS]).get(5)).toBe("AB2-301");
    expect(roomLabelMap(undefined).size).toBe(0);
  });

  test("lists room types once each", () => {
    expect(roomTypes(entries)).toEqual(["classroom", "lab"]);
  });
});

describe("filterRooms", () => {
  test("sorts free rooms first, longest free first", () => {
    expect(labels(filterRooms(entries, statuses, EMPTY_FILTERS, "10:30"))).toEqual([
      "AB1-201",
      "AB1-101",
      "AB1-202",
      "AB1-102",
      "AB2-301",
    ]);
  });

  test("filters by status", () => {
    const result = filterRooms(entries, statuses, { ...EMPTY_FILTERS, states: ["free"] }, "10:30");
    expect(labels(result)).toEqual(["AB1-201", "AB1-101"]);
  });

  test("filters by how long the room stays free", () => {
    const result = filterRooms(entries, statuses, { ...EMPTY_FILTERS, minFreeMinutes: 120 }, "10:30");
    expect(labels(result)).toEqual(["AB1-201"]);
  });

  test("filters by building, floor, type and query", () => {
    expect(labels(filterRooms(entries, statuses, { ...EMPTY_FILTERS, buildingId: 11 }, "10:30"))).toEqual(["AB2-301"]);
    expect(labels(filterRooms(entries, statuses, { ...EMPTY_FILTERS, buildingId: 10, level: 1 }, "10:30"))).toEqual([
      "AB1-201",
      "AB1-202",
    ]);
    expect(labels(filterRooms(entries, statuses, { ...EMPTY_FILTERS, type: "lab" }, "10:30"))).toEqual(["AB1-102"]);
    expect(labels(filterRooms(entries, statuses, { ...EMPTY_FILTERS, query: "30" }, "10:30"))).toEqual(["AB2-301"]);
  });

  test("rooms without a status sort last and fail status filters", () => {
    const partial = statusMap(STATUSES.filter((s) => s.room_id !== 1));
    const all = labels(filterRooms(entries, partial, EMPTY_FILTERS, "10:30"));
    expect(all[all.length - 1]).toBe("AB1-101");
    expect(labels(filterRooms(entries, partial, { ...EMPTY_FILTERS, states: ["free"] }, "10:30"))).toEqual(["AB1-201"]);
  });
});
