import { describe, expect, test } from "vitest";

import { statusMap } from "../../lib/rooms";
import { CAMPUS, STATUSES } from "../../test/fixtures";
import type { LabelBox } from "./labelPlacement";
import {
  FLOORS_WITHIN_METRES,
  PLACES_WITHIN_METRES,
  SELECTED_LIFT,
  byImportance,
  freeRoomsIn,
  sceneLabels,
  uncrowded,
  zoomTier,
} from "./labelPlacement";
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

  test("marks photo spots, and inside a building only those on the open floor", () => {
    const spot = { name: "Library", area: "AB1", building: "AB1", level: 1, x: 1, y: 5, z: 2, look: [1, 0, 0] as [number, number, number], photos: ["/photos/1.jpg"] };
    const tour = [spot, { ...spot, name: "Gate", building: null, level: 0 }];
    const photoNames = (view: object) => sceneLabels({ ...base, tour, ...view }).flatMap((l) => (l.kind === "photo" ? [l.name] : []));
    expect(photoNames({})).toEqual(["Library", "Gate"]);
    expect(photoNames({ buildingId: 10, floorId: 101 })).toEqual(["Library"]);
    expect(photoNames({ buildingId: 10, floorId: 100 })).toEqual([]);
  });

  test("says a name once: a place with photos stands for a landmark, or a building without rooms, of that name", () => {
    const [ab1, ab2] = CAMPUS.buildings;
    if (!ab1 || !ab2) throw new Error("fixture");
    const spot = { area: "Outside", building: null, level: 0, x: 1, y: 2, z: 3, look: [1, 0, 0] as [number, number, number], photos: ["/photos/1.jpg"] };
    const tour = ["Cafeteria", "Amphitheatre", ab2.name].map((name) => ({ ...spot, name }));
    const landmarks = ["Amphitheatre", "EDU sign"].map((name) => ({ name, x: 0, y: 0, z: 0 }));
    const buildings = [{ ...ab1, name: "Cafeteria", floors: [] }, ab2];
    const seen = sceneLabels({ ...base, buildings, landmarks, tour }).map((l) => `${l.kind} ${"name" in l ? l.name : ""}`);
    expect(seen).toEqual(["photo Cafeteria", "photo Amphitheatre", `photo ${ab2.name}`, "landmark EDU sign", `building ${ab2.name}`]);
  });

  test("a place with a landmark's name stands where the landmark is, not where its photos were taken", () => {
    const tour = [{ name: "Field", area: "Outside", building: null, level: 0, x: 1, y: 2, z: 3, look: [1, 0, 0] as [number, number, number], photos: ["/photos/1.jpg"] }];
    const landmarks = [{ name: "Field", x: 34, y: 2, z: 33 }];
    expect(sceneLabels({ ...base, tour, landmarks })[0]).toMatchObject({ kind: "photo", position: [34, 2, 33] });
  });

  test("a name that would cover another moves a little, and without a free spot is left out; a room or building stays", () => {
    const box = { x: 0, y: 0, width: 40, height: 20, isFixed: false };
    const at = (boxes: LabelBox[]) => uncrowded(boxes).map(({ id, x, y }) => [id, x, y]);
    expect(at([{ ...box, id: "a" }, { ...box, id: "free", x: 41 }])).toEqual([["a", 0, 0], ["free", 41, 0]]);
    expect(at([{ ...box, id: "building", isFixed: true }, { ...box, id: "lobby" }, { ...box, id: "room", isFixed: true }])).toEqual([["building", 0, 0], ["lobby", 0, 20], ["room", 0, 0]]);
    expect(uncrowded([{ ...box, id: "cut off", x: -20 }, { ...box, id: "whole", x: 50 }], 100).map((b) => b.id)).toEqual(["whole"]);
    const crowd = Array.from({ length: 9 }, (_, i) => ({ ...box, id: `n${i}` }));
    expect(uncrowded(crowd).length).toBeLessThan(crowd.length);
  });

  test("rooms and buildings get their space first, then the places with most photos", () => {
    const spot = { area: "AB1", building: "AB1", level: 0, x: 1, y: 5, z: 2, look: [1, 0, 0] as [number, number, number] };
    const tour = [{ ...spot, name: "Stairs", photos: ["/a.jpg"] }, { ...spot, name: "Lobby", photos: ["/b.jpg", "/c.jpg"] }];
    const landmarks = [{ name: "Main gate", x: 13, y: 7, z: -34 }];
    expect(byImportance(sceneLabels({ ...base, tour, landmarks })).map((l) => l.id)).toEqual(["b10", "b11", "p1", "p0", "lMain gate"]);
  });

  test("names landmarks on the campus view only", () => {
    const landmarks = [{ name: "Main gate", x: 13, y: 7, z: -34 }];
    expect(sceneLabels({ ...base, landmarks })[0]).toEqual({ kind: "landmark", id: "lMain gate", position: [13, 7, -34], name: "Main gate" });
    expect(sceneLabels({ ...base, landmarks, buildingId: 10 }).map((l) => l.kind)).toEqual(["room", "room"]);
  });

  test("keeps probably free apart from free", () => {
    const ab1 = CAMPUS.buildings[0];
    if (!ab1) throw new Error("fixture");
    expect(freeRoomsIn(ab1, statuses)).toEqual({ free: 2, probably: 1 });
    expect(freeRoomsIn(ab1, new Map())).toBeNull(); // no answer yet is not "0 free"
    expect(freeRoomsIn({ ...ab1, floors: [] }, statuses)).toBeNull(); // nor is a building whose rooms nobody listed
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

describe("zooming into a building with photo spots inside", () => {
  const spot = { x: 1, y: 2, z: 3, look: [1, 0, 0] as [number, number, number], photos: ["/photos/1.jpg"] };
  const tour = [
    { ...spot, name: "Lobby", area: "AB1, 1st floor (ground)", building: "AB1", level: 0 },
    { ...spot, name: "Hall", area: "AB1, 2nd floor", building: "AB1", level: 1 },
    { ...spot, name: "Library", area: "AB1, 2nd floor", building: "AB1", level: 1 },
    { ...spot, name: "Gate", area: "Outside", building: null, level: 0 },
  ];
  const labels = sceneLabels({ ...base, tour });
  const named = (name: string) => labels.find((l) => ("name" in l && l.name === name) || ("code" in l && l.code === name));

  test("far away shows the building's name, nearer one label per floor, closest its places", () => {
    expect(named("AB1")?.zoom?.tier).toBe("far");
    const floors = labels.flatMap((l) => (l.kind === "floor" ? [`${l.name} ${l.zoom?.tier}`] : []));
    expect(floors).toEqual(["1st floor near", "2nd floor near"]);
    expect(["Lobby", "Hall", "Library"].map((name) => named(name)?.zoom?.tier)).toEqual(["close", "close", "close"]);
  });

  test("all labels of a building switch together, by the camera's distance to its middle", () => {
    const centres = labels.flatMap((l) => (l.zoom ? [l.zoom.centre.join()] : []));
    expect(new Set(centres).size).toBe(1);
  });

  test("a building named by a photo spot of its name keeps that name at every distance", () => {
    const [ab1] = CAMPUS.buildings;
    if (!ab1) throw new Error("fixture");
    const cafeteria = { ...ab1, name: "Cafeteria", floors: [] };
    const named = sceneLabels({ ...base, buildings: [cafeteria], tour: [{ ...spot, name: "Cafeteria", area: "Cafeteria", building: "AB1", level: 0 }] });
    expect(named.map((l) => `${l.kind} ${"name" in l ? l.name : ""} ${l.zoom?.tier ?? "always"}`)).toEqual(["photo Cafeteria always"]);
  });

  test("places outside, and buildings without photo spots inside, show at every distance", () => {
    expect(named("Gate")?.zoom).toBeUndefined();
    expect(named("AB2")?.zoom).toBeUndefined();
  });

  test("a floor gets a label only when its photo spots name it", () => {
    const unnamed = sceneLabels({ ...base, tour: [{ ...spot, name: "Lobby", area: "AB1", building: "AB1", level: 0 }] });
    expect(unnamed.filter((l) => l.kind === "floor")).toEqual([]);
    const plain = sceneLabels({ ...base, tour: [{ ...spot, name: "Lobby", area: "AB1, ground floor", building: "AB1", level: 0 }] });
    expect(plain.flatMap((l) => (l.kind === "floor" ? [l.name] : []))).toEqual(["Ground floor"]);
  });

  test("inside an open building, its photo spots show at every distance", () => {
    const inside = sceneLabels({ ...base, tour, buildingId: 10, floorId: 101 });
    expect(inside.filter((l) => l.kind === "photo").map((l) => l.zoom)).toEqual([undefined, undefined]);
  });

  test("distance to the building decides what its labels show", () => {
    expect(zoomTier(FLOORS_WITHIN_METRES + 1)).toBe("far");
    expect(zoomTier(FLOORS_WITHIN_METRES)).toBe("near");
    expect(zoomTier(PLACES_WITHIN_METRES)).toBe("close");
  });
});
