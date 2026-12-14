/// <reference types="node" />
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

import type { TourStop } from "../../api/types";
import type { Vec3 } from "./sceneMath";
import type { WalkFile, WalkGrid } from "./walkGrid";
import { decodeWalk, findRoute, floorAt, floorOnRay, standNear, stride } from "./walkGrid";

/** A floor plan: one text row per row of cells, one metre each. "." is floor, "#" is wall, a digit is that height in steps of 0.25 m. */
function plan(...storeys: string[][]): WalkGrid {
  const [first = []] = storeys;
  const layers = storeys.map((rows) => {
    const heights = rows.join("").split("").map((c) => (c === "#" ? 0 : c === "." ? 1 : 1 + Number(c)));
    return btoa(String.fromCharCode(...heights.flatMap((height) => [0, height])));
  });
  return decodeWalk({ cell: 1, west: 0, north: 0, columns: first[0]?.length ?? 0, rows: first.length, lowest: 0, rise: 0.25, layers });
}

describe("a floor plan", () => {
  test("is unpacked from runs of equal cells", () => {
    const file: WalkFile = { cell: 0.5, west: -1, north: 2, columns: 3, rows: 1, lowest: -1, rise: 0.1, layers: [btoa(String.fromCharCode(1, 11, 0, 0))] };
    const grid = decodeWalk(file);
    expect(floorAt(grid, -0.9, 2.2, 0)).toBeCloseTo(0); // two cells of height 11
    expect(floorAt(grid, -0.4, 2.2, 0)).toBeCloseTo(0);
    expect(floorAt(grid, 0.1, 2.2, 0)).toBeNull(); // then one without a floor
    expect(floorAt(grid, 5, 2.2, 0)).toBeNull(); // off the plan
  });

  test("a file that is not a floor plan is refused", () => {
    expect(() => decodeWalk({ cell: 1 } as WalkFile)).toThrow(/floor plan/);
    expect(() => decodeWalk({ cell: 1, west: 0, north: 0, columns: 9, rows: 9, lowest: 0, rise: 1, layers: [btoa("ab")] })).toThrow(/floor plan/);
  });

  test("tells the storeys apart by height", () => {
    const grid = plan(["."], ["9"]);
    expect(floorAt(grid, 0.5, 0.5, 0.1)).toBe(0);
    expect(floorAt(grid, 0.5, 0.5, 2.2)).toBe(2.25);
    expect(floorAt(grid, 0.5, 0.5, 1.2)).toBeNull();
  });

  test("the nearest place to stand", () => {
    const grid = plan(["##..", "####"]);
    expect(standNear(grid, [1.6, 0, 1.2])).toEqual([2.5, 0, 0.5]);
    expect(standNear(grid, [2.2, 0.3, 0.4])).toEqual([2.2, 0, 0.4]); // already on a floor
    expect(standNear(grid, [60, 0, 0])).toBeNull();
  });
});

describe("taking a step", () => {
  const ROOM = plan(["######", "#....#", "#....#", "######"]);

  test("moves across the floor", () => {
    expect(stride(ROOM, [1.5, 0, 1.5], 0.4, 0.2)).toEqual([1.9, 0, 1.7]);
  });

  test("never goes through a wall, however fast", () => {
    const [x, , z] = stride(ROOM, [1.5, 0, 1.5], 40, 0);
    expect(x).toBeGreaterThan(4.4);
    expect(x).toBeLessThan(5);
    expect(Math.abs(z - 1.5)).toBeLessThan(0.2);
  });

  test("slides along a wall met at an angle", () => {
    const [x, , z] = stride(ROOM, [1.5, 0, 1.2], 1.5, -1.5);
    expect(x).toBeCloseTo(3);
    expect(z).toBeGreaterThanOrEqual(1);
  });

  test("climbs a step, but not a ledge", () => {
    expect(stride(plan([".1234"]), [0.5, 0, 0.5], 4, 0)).toEqual([4.5, 1, 0.5]);
    expect(stride(plan([".3..."]), [0.5, 0, 0.5], 4, 0)[0]).toBeLessThan(1);
  });
});

describe("a line of sight", () => {
  const DOWN_EAST: Vec3 = [Math.SQRT1_2, -Math.SQRT1_2, 0];

  test("comes down on the floor it is aimed at", () => {
    const [x, y, z] = floorOnRay(plan(["......"]), [0.5, 2, 0.5], DOWN_EAST, 20) ?? [];
    expect(x).toBeCloseTo(2.5, 0);
    expect(y).toBe(0);
    expect(z).toBe(0.5);
  });

  test("goes through a hole in the floor to the floor below", () => {
    const [x, y] = floorOnRay(plan(["......"], ["99##99"]), [0.5, 5, 0.5], DOWN_EAST, 20) ?? [];
    expect(x).toBeCloseTo(5.5, 0);
    expect(y).toBe(0);
  });

  test("meets the floor above before the one below", () => {
    expect(floorOnRay(plan(["......"], ["...999"]), [0.5, 5, 0.5], DOWN_EAST, 20)?.[1]).toBe(2.25);
  });

  test("finds nothing up in the air, or too far away", () => {
    expect(floorOnRay(plan(["......"]), [0.5, 2, 0.5], [Math.SQRT1_2, Math.SQRT1_2, 0], 20)).toBeNull();
    expect(floorOnRay(plan(["......"]), [0.5, 2, 0.5], DOWN_EAST, 1)).toBeNull();
    expect(floorOnRay(plan(["......"]), [-9, 2, 0.5], [0, -1, 0], 20)).toBeNull(); // off the plan
  });
});

describe("finding the way", () => {
  test("goes round a wall", () => {
    const grid = plan([".....", ".###.", "....."]);
    const route = findRoute(grid, [0.5, 0, 1.5], [4.5, 0, 1.5]) ?? [];
    expect(route[0]).toEqual([0.5, 0, 1.5]);
    expect(route.at(-1)).toEqual([4.5, 0, 1.5]);
    for (const [x, y, z] of route) expect(floorAt(grid, x, z, y)).not.toBeNull();
  });

  test("does not cut a corner", () => {
    expect(findRoute(plan([".#", "#."]), [0.5, 0, 0.5], [1.5, 0, 1.5])).toBeNull();
  });

  test("keeps off the walls where there is room", () => {
    const grid = plan(["...........", "...........", "...........", "...........", "..........."]);
    const route = findRoute(grid, [0.5, 0, 0.5], [10.5, 0, 0.5]) ?? [];
    expect(Math.max(...route.map(([, , z]) => z))).toBeGreaterThan(1);
  });

  test("takes the stairs to the floor above", () => {
    const grid = plan(["........", "12345678"], ["99999999", "########"]);
    const route = findRoute(grid, [0.5, 0, 0.5], [0.5, 2.25, 0.5]) ?? [];
    expect(route.at(-1)).toEqual([0.5, 2.25, 0.5]);
    expect(Math.max(...route.map(([x]) => x))).toBeGreaterThan(5); // along the stairs, not straight up
  });

  test("there is no way out of a closed room", () => {
    expect(findRoute(plan([".#."]), [0.5, 0, 0.5], [2.5, 0, 0.5])).toBeNull();
  });
});

describe("the real campus", () => {
  const grid = decodeWalk(JSON.parse(readFileSync("public/models/edu/walk.json", "utf8")) as WalkFile);
  const { tour, walk } = (JSON.parse(readFileSync("../backend/data/edu_main.json", "utf8")) as { site: { tour: TourStop[]; walk: { start: string } } }).site;
  const EYES = 1.6;
  const spot = (name: string): Vec3 => {
    const stop = tour.find((s) => s.name === name);
    const floor = stop && standNear(grid, [stop.x, stop.y - EYES, stop.z]);
    if (!floor) throw new Error(`Nowhere to stand at ${name}`);
    return floor;
  };

  test.each([
    "Main road and gate", "Entrance plaza", "LED wall", "Field", "Passage beside the cafeteria", "Amphitheatre", "EDU gate and SYNC", "Roof terrace",
    "Cafeteria", "Admissions and University Services", "Entrance corridor", "Dean's and Proctor's rooms", "Computer labs", "Lobby", "Main stairs",
    "Water area and washroom", "Ground-floor corridors", "Faculty area corridor", "First floor around the atrium", "Prayer area", "Library",
    "Class Room 204", "Glass corridor", "First-floor corridors", "Way to Novus", "Novus lobby",
    // Up the steel stairs (owner's pics 16 and 19): where they stand in the tower is a guess.
    "Novus 2nd-floor hall", "Novus help desk and offices", "Female Common Room and SoSET faculty", "Classroom-502 and prayer room",
    "Classroom-601 and 602", "Classroom 703 and red-sofa lounge", "Novus Library",
  ])("one can walk from the entrance to: %s", (name) => {
    expect(findRoute(grid, spot(walk.start), spot(name))).not.toBeNull();
  });

  test("the way to the library climbs the main stairs", () => {
    const route = findRoute(grid, spot("Lobby"), spot("Library")) ?? [];
    const onStairs = route.filter(([, y]) => y > 0.8 && y < 3);
    expect(onStairs.length).toBeGreaterThan(5);
    for (const [x, , z] of onStairs) {
      expect(x).toBeGreaterThan(-63);
      expect(x).toBeLessThan(-54);
      expect(z).toBeGreaterThan(25);
      expect(z).toBeLessThan(29);
    }
  });

  test.each(["Back stairs", "Second-floor corridor", "Top-floor corridor"])("no way is made up to: %s", (name) => {
    // The photos do not show how to get there. Once the owner says, the model gets stairs and this test goes.
    expect(findRoute(grid, spot(walk.start), spot(name))).toBeNull();
  });
});
