import { describe, expect, test } from "vitest";

import { CAMPUS } from "../../test/fixtures";
import { FLOOR_HEIGHT, floorY, footprintOf, layoutOf, roomPlacement, rotationRadians, toWorld, isDrag } from "./sceneMath";

const FP = { x: 0, z: 0, w: 40, d: 18, rotation: 0 };
const ab1 = CAMPUS.buildings[0];
const ab2 = CAMPUS.buildings[1];

describe("scene geometry", () => {
  test("stacks floors at a fixed height", () => {
    expect(floorY(0)).toBe(0);
    expect(floorY(2)).toBeCloseTo(2 * FLOOR_HEIGHT);
  });

  test("converts footprint rotation from degrees", () => {
    expect(rotationRadians({ ...FP, rotation: 90 })).toBeCloseTo(Math.PI / 2);
    expect(rotationRadians({ x: 0, z: 0, w: 1, d: 1 })).toBe(0);
  });

  test("uses the surveyed footprint, or lines buildings up so they never overlap", () => {
    if (!ab1 || !ab2) throw new Error("fixture");
    expect(footprintOf(ab1, 0)).toEqual(ab1.footprint);
    expect(footprintOf(ab2, 1)).toMatchObject({ x: 50, z: 0 });
    expect(footprintOf(ab2, 2)).toMatchObject({ x: 100 });
  });

  test("lays rooms without a layout in two rows inside the footprint", () => {
    const room = ab1?.floors[0]?.rooms[0];
    if (!room) throw new Error("fixture");
    expect(layoutOf(room, 0, 4, FP)).toEqual({ x: -10, z: -4.5, w: 19.6, d: 8 });
    expect(layoutOf(room, 3, 4, FP)).toMatchObject({ x: 10, z: 4.5 });
    const placed = { ...room, layout: { x: 1, z: 2, w: 3, d: 4 } };
    expect(layoutOf(placed, 0, 4, FP)).toEqual({ x: 1, z: 2, w: 3, d: 4 });
  });

  test("places a room box on top of its floor slab", () => {
    const { position, size } = roomPlacement({ x: 1, z: 2, w: 3, d: 4 }, 1);
    expect(position[0]).toBe(1);
    expect(position[1]).toBeCloseTo(4.95);
    expect(position[2]).toBe(2);
    expect(size).toEqual([3, 2.6, 4]);
  });
});

describe("world positions", () => {
  test("offsets local points by the footprint", () => {
    expect(toWorld({ ...FP, x: 10, z: -5 }, [1, 2, 3])).toEqual([11, 2, -2]);
  });

  test("rotates about the vertical axis like three.js", () => {
    const [x, y, z] = toWorld({ ...FP, rotation: 90 }, [1, 0, 0]);
    expect(x).toBeCloseTo(0);
    expect(y).toBe(0);
    expect(z).toBeCloseTo(-1);
  });
});

test("a drag across a building is not a tap on it", () => {
  expect(isDrag({ delta: 2 })).toBe(false);
  expect(isDrag({ delta: 40 })).toBe(true);
});
