import { PerspectiveCamera, Vector3 } from "three";
import { describe, expect, test } from "vitest";

import type { CameraFrame, Insets, Size } from "./cameraMath";
import { campusFrame, fitFrame, floorFrame, focalShift, FOV_DEGREES, mapInsets, centredFrame, twistBetween } from "./cameraMath";
import { floorY } from "./sceneMath";

const FP = { x: 0, z: 0, w: 40, d: 18, rotation: 0 };
const PHONE = { width: 360, height: 560 };
const DESKTOP = { width: 1440, height: 780 };
const NONE: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

/** Where the frame's points land on the canvas, in pixels, using three.js as the judge. */
function project(frame: CameraFrame, size: Size, insets: Insets): { x: number; y: number }[] {
  const { position, target } = fitFrame(frame, size, insets);
  const camera = new PerspectiveCamera(FOV_DEGREES, size.width / size.height, 0.5, 3000);
  camera.position.set(...position);
  camera.lookAt(...target);
  const distance = camera.position.distanceTo(new Vector3(...target));
  const [x, y] = focalShift(size, insets, distance);
  camera.translateX(x);
  camera.translateY(-y); // like camera-controls: +y is down
  camera.updateMatrixWorld();
  return frame.points.map((point) => {
    const ndc = new Vector3(...point).project(camera);
    return { x: ((ndc.x + 1) / 2) * size.width, y: ((1 - ndc.y) / 2) * size.height };
  });
}

function bounds(points: { x: number; y: number }[]) {
  const [xs, ys] = [points.map((p) => p.x), points.map((p) => p.y)];
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
}

describe("fitting a view", () => {
  const views: [string, CameraFrame][] = [
    ["campus", campusFrame([FP, { x: 45, z: 30, w: 30, d: 18, rotation: 90 }], 6)],
    ["ground floor", floorFrame(FP, 0, false)],
    ["ground floor, portrait", floorFrame(FP, 0, true)],
    ["top floor of a turned building, portrait", floorFrame({ ...FP, x: 80, rotation: 35 }, 9, true)],
    ["very long building, portrait", floorFrame({ ...FP, w: 140 }, 1, true)],
  ];

  test.each(views)("%s stays clear of the panels on every screen", (_name, frame) => {
    for (const size of [PHONE, DESKTOP, { width: 780, height: 320 }]) {
      const insets = mapInsets(size, { hasBuilding: true, hasRoom: false });
      const box = bounds(project(frame, size, insets));
      expect(box.left).toBeGreaterThanOrEqual(insets.left);
      expect(box.top).toBeGreaterThanOrEqual(insets.top);
      expect(box.right).toBeLessThanOrEqual(size.width - insets.right);
      expect(box.bottom).toBeLessThanOrEqual(size.height - insets.bottom);
    }
  });

  test.each(views)("%s is as large as it can be", (_name, frame) => {
    const box = bounds(project(frame, PHONE, NONE));
    const slack = Math.min(box.left, box.top, PHONE.width - box.right, PHONE.height - box.bottom);
    expect(slack).toBeCloseTo(20); // the margin, so one edge always touches it
  });

  test("survives a panel as large as the map", () => {
    const { position } = fitFrame(floorFrame(FP, 0, true), PHONE, { ...NONE, bottom: 900, left: 900 });
    expect(position.every(Number.isFinite)).toBe(true);
  });
});

describe("what to look at", () => {
  test("an empty campus still has a view", () => {
    const { target, points } = campusFrame([], 1);
    expect(target[0]).toBe(0);
    expect(points.length).toBeGreaterThan(0);
  });

  test("the campus view aims between the outer walls, counting rotation", () => {
    expect(campusFrame([FP, { ...FP, x: 100 }], 1).target[0]).toBeCloseTo(50);
    const turned = campusFrame([FP, { ...FP, x: 100, rotation: 90 }], 1); // -20 to 109
    expect(turned.target[0]).toBeCloseTo(44.5);
  });

  test("a floor view aims at that floor from above", () => {
    const { target, direction } = floorFrame({ ...FP, x: 10, z: 5 }, 2, false);
    expect(target).toEqual([10, floorY(2), 5]);
    expect(direction[1]).toBeGreaterThan(0);
  });

  test("on a portrait screen the long side of the building runs up the screen", () => {
    const longAxis = (rotation: number) => {
      const [x, , z] = floorFrame({ ...FP, rotation }, 0, true).direction;
      return x > z ? "x" : "z";
    };
    expect(longAxis(0)).toBe("x"); // FP is wider than deep
    expect(longAxis(90)).toBe("z");
    expect(longAxis(180)).toBe("x");
  });
});

describe("panels over the map", () => {
  test("shifts the scene toward the middle of the uncovered part", () => {
    const distance = 280 / Math.tan((FOV_DEGREES * Math.PI) / 360); // one pixel is one metre
    const shift = (insets: Partial<Insets>) => focalShift(PHONE, { ...NONE, ...insets }, distance);
    expect(shift({ bottom: 300 })[1]).toBeCloseTo(150); // camera down, so the scene moves up
    expect(shift({ left: 80 })[0]).toBeCloseTo(-40); // camera left, so the scene moves right
    expect(shift({ right: 80 })[0]).toBeCloseTo(40);
  });

  test("a room panel covers the bottom on phones and the right side on wide screens", () => {
    expect(mapInsets(PHONE, { hasBuilding: true, hasRoom: true })).toMatchObject({ right: 0, bottom: 336 });
    expect(mapInsets(DESKTOP, { hasBuilding: true, hasRoom: true }).right).toBeGreaterThan(380);
    expect(mapInsets(PHONE, { hasBuilding: false, hasRoom: false })).toMatchObject({ left: 0, right: 0 });
  });
});

test("a centred frame brings a lopsided view closer", () => {
  const size = { width: 1200, height: 700 };
  const none = { top: 0, right: 0, bottom: 0, left: 0 };
  const frame = { target: [0, 0, 0] as [number, number, number], direction: [0.8, 0.5, -0.3] as [number, number, number], points: [[-90, 0, 0], [-90, 10, 40], [0, 0, 0], [0, 8, 40]] as [number, number, number][] };
  const distanceOf = (f: typeof frame) => {
    const { position, target } = fitFrame(f, size, none);
    return Math.hypot(...position.map((value, i) => value - (target[i] ?? 0)));
  };
  const centred = centredFrame(frame, size, none);
  expect(distanceOf(centred as typeof frame)).toBeLessThan(distanceOf(frame));
  expect(centred.target[1]).toBeCloseTo(0);
});

test("two fingers turn the map the short way round", () => {
  expect(twistBetween(0.2, 0.5)).toBeCloseTo(0.3);
  expect(twistBetween(Math.PI - 0.1, -Math.PI + 0.1)).toBeCloseTo(0.2); // past the left side
  expect(twistBetween(-Math.PI + 0.1, Math.PI - 0.1)).toBeCloseTo(-0.2);
});
