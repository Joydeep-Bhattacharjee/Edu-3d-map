import { describe, expect, test } from "vitest";

import { statusMap } from "../../lib/rooms";
import { CAMPUS, STATUSES } from "../../test/fixtures";
import { SELECTED_LIFT, freeRoomsIn, sceneLabels } from "./labelPlacement";
import { floorY } from "./sceneMath";

const statuses = statusMap(STATUSES);
const base = { buildings: CAMPUS.buildings, statuses, buildingId: null, floorId: null, roomId: null };

describe("scene labels", () => {
  test("campus view labels every building with its free rooms", () => {
    const labels = sceneLabels(base);
    expect(labels.map((l) => l.id)).toEqual(["b10", "b11"]);
    const [ab1] = labels;
    expect(ab1).toMatchObject({ kind: "building", code: "AB1", counts: { free: 2, probably: 1 } });
    expect(ab1?.position[1]).toBeGreaterThan(floorY(2));
  });

  test("marks made-up buildings on their label", () => {
    const [first, second] = CAMPUS.buildings;
    if (!first || !second) throw new Error("fixture");
    const labels = sceneLabels({ ...base, buildings: [{ ...first, is_placeholder: true }, second] });
    expect(labels).toMatchObject([{ code: "AB1", isPlaceholder: true }, { code: "AB2", isPlaceholder: false }]);
  });

  test("keeps probably free apart from free", () => {
    const ab1 = CAMPUS.buildings[0];
    if (!ab1) throw new Error("fixture");
    expect(freeRoomsIn(ab1, statuses)).toEqual({ free: 2, probably: 1 });
    expect(freeRoomsIn(ab1, new Map())).toBeNull(); // no answer yet is not "0 free"
  });

  test("building view labels the rooms of the chosen floor", () => {
    const labels = sceneLabels({ ...base, buildingId: 10, floorId: 101, roomId: 3 });
    expect(labels.map((l) => l.id)).toEqual(["r3", "r4"]);
    const [selected, other] = labels;
    expect(selected).toMatchObject({ kind: "room", code: "201", state: "free", isSelected: true, floorId: 101 });
    expect(other).toMatchObject({ code: "202", state: "probably_free", isSelected: false });
    expect((selected?.position[1] ?? 0) - (other?.position[1] ?? 0)).toBeCloseTo(SELECTED_LIFT);
  });

  test("defaults to the lowest listed floor and falls back for unknown buildings", () => {
    expect(sceneLabels({ ...base, buildingId: 10 }).map((l) => l.id)).toEqual(["r1", "r2"]);
    expect(sceneLabels({ ...base, buildingId: 999 }).map((l) => l.kind)).toEqual(["building", "building"]);
  });

  test("rooms without an answer yet read as not loaded, never as unknown or free", () => {
    const [label] = sceneLabels({ ...base, statuses: new Map(), buildingId: 11 });
    expect(label).toMatchObject({ code: "301", state: "pending" });
  });

  test("modelled buildings only label rooms with an explicit position", () => {
    const [ab1] = CAMPUS.buildings;
    const floor = ab1?.floors[0];
    const [first, second] = floor?.rooms ?? [];
    if (!ab1 || !floor || !first || !second) throw new Error("fixture");
    const modelled = {
      ...ab1,
      model_url: "/models/ab1.glb",
      floors: [{ ...floor, rooms: [{ ...first, layout: { x: 0, z: 0, w: 4, d: 4 } }, second] }],
    };
    const labels = sceneLabels({ ...base, buildings: [modelled], buildingId: 10 });
    expect(labels.map((l) => l.id)).toEqual(["r1"]);
  });
});
