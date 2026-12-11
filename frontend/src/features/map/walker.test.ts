import { describe, expect, test } from "vitest";

import { decodeWalk } from "./walkGrid";
import type { Walker } from "./walker";
import { aimAt, EYE_HEIGHT, facing, headTo, isStill, isWalkingKey, motionOf, moveOn, placeNear, standAt, STILL, turnedBy, walkTo } from "./walker";

/** A level floor, 40 m each way. */
const GRID = decodeWalk({ cell: 1, west: 0, north: 0, columns: 40, rows: 40, lowest: 0, rise: 1, layers: [btoa(String.fromCharCode(...Array.from({ length: 1600 }, () => [0, 1]).flat()))] });
const NORTH = 0;
const EAST = -Math.PI / 2;

function after(seconds: number, walker: Walker, motion = STILL): Walker {
  let now = walker;
  for (let t = 0; t < seconds; t += 1 / 60) now = moveOn(now, GRID, motion, 1 / 60);
  return now;
}

describe("standing", () => {
  test("looks from eye height the way the photo was taken", () => {
    const walker = standAt([20, 0, 20], facing([1, 0, 0]));
    expect(walker.eye).toEqual([20, EYE_HEIGHT, 20]);
    expect(walker.yaw).toBeCloseTo(EAST);
    expect(facing([0, 0, -1])).toBeCloseTo(NORTH);
    expect(isStill(walker)).toBe(true);
  });

  test("stays where it is", () => {
    expect(after(1, standAt([20, 0, 20], NORTH)).at).toEqual([20, 0, 20]);
  });

  test("looks round and up, but not over backwards", () => {
    const walker = turnedBy(turnedBy(standAt([20, 0, 20], NORTH), 1, 0.2), 0, 9);
    expect(walker.yaw).toBe(1);
    expect(walker.pitch).toBeLessThan(Math.PI / 2);
  });
});

describe("steering", () => {
  test("goes forward the way it looks", () => {
    const [x, , z] = after(1, standAt([20, 0, 20], EAST), { ...STILL, forward: 1 }).at;
    expect(x).toBeGreaterThan(21.5);
    expect(z).toBeCloseTo(20);
  });

  test("steps to the right of where it looks", () => {
    const [x, , z] = after(1, standAt([20, 0, 20], NORTH), { ...STILL, sideways: 1 }).at;
    expect(x).toBeGreaterThan(21);
    expect(z).toBeCloseTo(20);
  });

  test("is no faster on the diagonal, and faster when running", () => {
    const gone = (motion: object) => {
      const [x, , z] = after(1, standAt([20, 0, 20], NORTH), { ...STILL, ...motion }).at;
      return Math.hypot(x - 20, z - 20);
    };
    expect(gone({ forward: 1, sideways: 1 })).toBeCloseTo(gone({ forward: 1 }), 1);
    expect(gone({ forward: 1, isRunning: true })).toBeGreaterThan(gone({ forward: 1 }) * 1.5);
  });

  test("turns left for a positive turn", () => {
    expect(after(0.5, standAt([20, 0, 20], NORTH), { ...STILL, turn: 1 }).yaw).toBeGreaterThan(0.3);
  });

  test("the eyes follow without jumping, and settle", () => {
    const step = moveOn(standAt([20, 0, 20], NORTH), GRID, { ...STILL, forward: 1 }, 0.1);
    expect(step.eye[2]).toBeGreaterThan(step.at[2]); // a little behind
    expect(isStill(step)).toBe(false);
    expect(isStill(after(2, step))).toBe(true);
  });
});

describe("walking to a place", () => {
  test("gets there, and looks at it", () => {
    const start = walkTo(standAt([5.5, 0, 5.5], NORTH), [[5.5, 0, 5.5], [12.5, 0, 5.5], [12.5, 0, 12.5]], facing([0, 0, 1]));
    expect(isStill(start)).toBe(false);
    const end = after(12, start);
    expect(end.at[0]).toBeCloseTo(12.5);
    expect(end.at[2]).toBeCloseTo(12.5);
    expect(Math.cos(end.yaw - facing([0, 0, 1]))).toBeCloseTo(1, 2);
    expect(end.route).toBeNull();
  });

  test("looks where it is going", () => {
    const walker = after(2, walkTo(standAt([5.5, 0, 5.5], NORTH), [[5.5, 0, 5.5], [30.5, 0, 5.5]], NORTH));
    expect(walker.yaw).toBeCloseTo(EAST, 1);
    expect(walker.at[0]).toBeGreaterThan(7);
  });

  test("taking over the steering ends it", () => {
    const start = walkTo(standAt([5.5, 0, 5.5], EAST), [[5.5, 0, 5.5], [30.5, 0, 5.5]], NORTH);
    expect(moveOn(start, GRID, { ...STILL, forward: -1 }, 0.1).route).toBeNull();
    expect(moveOn(start, GRID, STILL, 0.1).route).not.toBeNull();
  });
});

describe("a tap on the picture", () => {
  const walker = standAt([20, 0, 20], EAST);
  const eyes: [number, number, number] = [20, EYE_HEIGHT, 20];
  const downEast: [number, number, number] = [Math.SQRT1_2, -Math.SQRT1_2, 0];

  test("on the floor goes to that spot", () => {
    const [x, y, z] = aimAt(GRID, walker, eyes, downEast, null) ?? [];
    expect(x).toBeCloseTo(20 + EYE_HEIGHT, 0);
    expect([y, z]).toEqual([0, 20]);
  });

  test("on a wall goes to the foot of it, on this side", () => {
    const [x, y] = aimAt(GRID, walker, eyes, [1, 0, 0], [26, EYE_HEIGHT, 20]) ?? [];
    expect(x).toBeGreaterThan(25);
    expect(x).toBeLessThan(26);
    expect(y).toBe(0);
  });

  test("on the floor behind a wall goes no further than the wall", () => {
    const [x] = aimAt(GRID, walker, eyes, downEast, [20.5, 1.1, 20]) ?? [];
    expect(x).toBeLessThan(20.5);
  });

  test("in the sky goes nowhere", () => {
    expect(aimAt(GRID, walker, eyes, [Math.SQRT1_2, Math.SQRT1_2, 0], null)).toBeNull();
  });

  test("sets off on foot, to look onward at the end", () => {
    const going = headTo(walker, GRID, [20, 0, 30]);
    expect(going?.route?.points.at(-1)).toEqual([20, 0, 30]);
    expect(Math.abs(going?.route?.yaw ?? 0)).toBeCloseTo(Math.PI); // south, the way it went
    const there = after(8, going as Walker);
    expect(there.at[2]).toBeCloseTo(30);
  });

  test("looks on the way it was tapped, though the route bends", () => {
    const corridor = decodeWalk({ cell: 1, west: 0, north: 0, columns: 12, rows: 5, lowest: 0, rise: 1, layers: [btoa(String.fromCharCode(...Array.from({ length: 60 }, () => [0, 1]).flat()))] });
    const going = headTo(standAt([0.5, 0, 0.5], EAST), corridor, [11.5, 0, 0.5]);
    expect(going?.route?.yaw).toBeCloseTo(EAST);
  });

  test("on the spot already stays put, and off the floor goes nowhere", () => {
    expect(headTo(walker, GRID, [20.1, 0, 20])).toBe(walker);
    expect(headTo(walker, GRID, [99, 0, 99])).toBeNull();
  });
});

describe("keys and buttons", () => {
  test("add up, and opposites cancel", () => {
    expect(motionOf(["KeyW", "ArrowLeft", "ShiftLeft"], STILL)).toEqual({ forward: 1, sideways: 0, turn: 1, isRunning: true });
    expect(motionOf(["KeyW", "ArrowDown"], STILL)).toEqual(STILL);
    expect(motionOf(["KeyW", "ArrowUp"], { ...STILL, forward: 1 }).forward).toBe(1);
    expect(motionOf(["KeyX"], STILL)).toEqual(STILL);
    expect([isWalkingKey("KeyD"), isWalkingKey("Tab")]).toEqual([true, false]);
  });
});

test("the place someone is at is the closest one on the same floor", () => {
  const places = [{ x: 0, y: 1.8, z: 0 }, { x: 3, y: 1.8, z: 0 }, { x: 0, y: 5.2, z: 0 }];
  expect(placeNear(places, [1, 0.2, 0])).toBe(0);
  expect(placeNear(places, [2, 0.2, 0])).toBe(1);
  expect(placeNear(places, [1, 3.6, 0])).toBe(2);
  expect(placeNear(places, [40, 0.2, 0])).toBeNull();
});
