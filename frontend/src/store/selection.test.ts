import { describe, expect, test } from "vitest";

import { CAMPUS } from "../test/fixtures";
import { defaultFloorId, validSelection } from "./selection";

const pick = (buildingId: number | null, floorId: number | null, roomId: number | null) => ({ buildingId, floorId, roomId });

describe("validSelection", () => {
  test("keeps a selection that matches the campus", () => {
    const selection = pick(10, 101, 3);
    expect(validSelection(CAMPUS, selection)).toBe(selection);
    const overview = pick(null, null, null);
    expect(validSelection(CAMPUS, overview)).toBe(overview);
  });

  test("a room decides its own floor and building", () => {
    expect(validSelection(CAMPUS, pick(null, null, 3))).toEqual(pick(10, 101, 3));
    expect(validSelection(CAMPUS, pick(11, 110, 3))).toEqual(pick(10, 101, 3));
  });

  test("a building without a valid floor opens on the ground floor", () => {
    expect(validSelection(CAMPUS, pick(10, null, null))).toEqual(pick(10, 100, null));
    expect(validSelection(CAMPUS, pick(10, 110, 999))).toEqual(pick(10, 100, null));
  });

  test("an unknown building returns to the campus instead of dimming every building", () => {
    expect(validSelection(CAMPUS, pick(999, 1, 2000))).toEqual(pick(null, null, null));
  });
});

test("the default floor is the ground floor even when a basement comes first", () => {
  const [building] = CAMPUS.buildings;
  if (!building) throw new Error("fixture");
  const basement = { id: 99, level: -1, name: "Basement", rooms: [] };
  expect(defaultFloorId({ ...building, floors: [basement, ...building.floors] })).toBe(100);
  expect(defaultFloorId({ ...building, floors: [basement] })).toBe(99);
  expect(defaultFloorId({ ...building, floors: [] })).toBeNull();
});
