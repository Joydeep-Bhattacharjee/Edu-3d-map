/** Where the camera goes: what has to stay in view, and how far back that puts it. */
import type { Footprint } from "../../api/types";
import type { Vec3 } from "./sceneMath";
import { floorY, halfExtents, ROOM_HEIGHT, toWorld } from "./sceneMath";

export interface CameraGoal {
  position: Vec3;
  target: Vec3;
}

/** A view to fit: look at `target` from `direction`, with every point on screen. */
export interface CameraFrame {
  target: Vec3;
  /** From the target toward the camera. Any length. */
  direction: Vec3;
  points: readonly Vec3[];
}

export interface Size {
  width: number;
  height: number;
}

/** Pixels of the canvas covered by panels on each side. */
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export const FOV_DEGREES = 38;

const CORNER_VIEW: Vec3 = [0.8, 0.85, 0.9]; // shows two walls of every building
const FLOOR_VIEW: Vec3 = [0.35, 0.95, 0.75];
const LENGTHWISE_X: Vec3 = [0.75, 1, 0.16];
const LENGTHWISE_Z: Vec3 = [0.16, 1, 0.75];

function boxCorners(fp: Footprint, bottom: number, top: number): Vec3[] {
  const [w, d] = [fp.w / 2, fp.d / 2];
  return [bottom, top].flatMap((y) =>
    [[-w, -d], [-w, d], [w, -d], [w, d]].map(([x = 0, z = 0]) => toWorld(fp, [x, y, z])),
  );
}

const EMPTY_SITE: Footprint = { x: 0, z: 0, w: 60, d: 60, rotation: 0 };

function middle(values: readonly number[]): number {
  return (Math.min(...values) + Math.max(...values)) / 2;
}

/** The whole campus. `storeys` is the number of floors of the tallest building. */
export function campusFrame(footprints: readonly Footprint[], storeys: number, direction: Vec3 = CORNER_VIEW): CameraFrame {
  const site = footprints.length > 0 ? footprints : [EMPTY_SITE];
  const points = site.flatMap((fp) => boxCorners(fp, 0, floorY(storeys)));
  return {
    target: [middle(points.map((p) => p[0])), floorY(storeys) / 3, middle(points.map((p) => p[2]))],
    direction,
    points,
  };
}

/** One floor from above. On a portrait screen the building's long side runs up the screen. */
export function floorFrame(fp: Footprint, level: number, isPortrait: boolean): CameraFrame {
  const y = floorY(level) + (fp.base ?? 0);
  const [halfX, halfZ] = halfExtents(fp);
  const lengthwise = halfX > halfZ ? LENGTHWISE_X : LENGTHWISE_Z;
  return {
    target: [fp.x, y, fp.z],
    direction: isPortrait ? lengthwise : FLOOR_VIEW,
    points: boxCorners(fp, y, y + ROOM_HEIGHT),
  };
}

const PHONE_WIDTH = 640; // Tailwind "sm": below it the room panel is a bottom sheet
const TOP_BAR_PX = 56;
const FLOOR_STEPPER_PX = 76;
const KEY_PX = 56;
const SIDE_PANEL_PX = 408;
const SHEET_SHARE = 0.6; // RoomPanel's max-h-[60%] on phones

export function isPhoneSize(size: Size): boolean {
  return size.width < PHONE_WIDTH;
}

/** What the map's own overlays cover, so rooms can be framed in the part that stays visible. */
export function mapInsets(size: Size, { hasBuilding, hasRoom }: { hasBuilding: boolean; hasRoom: boolean }): Insets {
  const isPhone = isPhoneSize(size);
  return {
    top: TOP_BAR_PX,
    left: hasBuilding ? FLOOR_STEPPER_PX : 0,
    right: hasRoom && !isPhone ? SIDE_PANEL_PX : 0,
    bottom: hasRoom && isPhone ? size.height * SHEET_SHARE : KEY_PX,
  };
}

const MARGIN_PX = 20;
const MIN_FREE_PX = 80;
const MIN_DISTANCE = 12;

const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v: Vec3): Vec3 => {
  const length = Math.hypot(...v);
  return [v[0] / length, v[1] / length, v[2] / length];
};

function pixelsPerTangent(size: Size): number {
  return size.height / 2 / Math.tan((FOV_DEGREES * Math.PI) / 360);
}

/** How far the middle of the uncovered part is from the middle of the canvas: right and up. */
function freeCentre(insets: Insets): [number, number] {
  return [(insets.left - insets.right) / 2, (insets.bottom - insets.top) / 2];
}

/**
 * The closest camera that keeps every point of the frame in the uncovered part of the canvas,
 * given that focalShift() then puts the target in the middle of that part.
 */
export function fitFrame({ target, direction, points }: CameraFrame, size: Size, insets: Insets): CameraGoal {
  const back = unit(direction);
  const right = unit(cross([0, 1, 0], back));
  const up = cross(back, right);
  const scale = pixelsPerTangent(size);
  const [centreX, centreY] = freeCentre(insets);
  const halfWidth = Math.max(MIN_FREE_PX, size.width - insets.left - insets.right - 2 * MARGIN_PX) / 2;
  const halfHeight = Math.max(MIN_FREE_PX, size.height - insets.top - insets.bottom - 2 * MARGIN_PX) / 2;

  // A point `nearer` metres closer than the target lands at centre + (across * scale + centre * nearer)
  // / (distance - nearer), hence one lower bound on the distance per screen edge.
  const distances = points.flatMap((point) => {
    const offset: Vec3 = [point[0] - target[0], point[1] - target[1], point[2] - target[2]];
    const nearer = dot(offset, back);
    const bound = (across: number, centre: number, half: number) =>
      nearer + Math.abs(across * scale + centre * nearer) / half;
    return [bound(dot(offset, right), centreX, halfWidth), bound(dot(offset, up), centreY, halfHeight)];
  });
  const distance = Math.max(MIN_DISTANCE, ...distances);
  return { target, position: [target[0] + back[0] * distance, target[1] + back[1] * distance, target[2] + back[2] * distance] };
}

/** The same view, aimed so that what has to fit sits in the middle of the screen. Its target stays at the same height. */
export function centredFrame(frame: CameraFrame, size: Size, insets: Insets): CameraFrame {
  const back = unit(frame.direction);
  const right = unit(cross([0, 1, 0], back));
  const up = cross(back, right);
  let target = frame.target;
  for (let round = 0; round < 6; round += 1) {
    const { position } = fitFrame({ ...frame, target }, size, insets);
    const distance = Math.hypot(position[0] - target[0], position[1] - target[1], position[2] - target[2]);
    const seen = frame.points.map((point) => {
      const offset: Vec3 = [point[0] - target[0], point[1] - target[1], point[2] - target[2]];
      const depth = distance - dot(offset, back);
      return [dot(offset, right) / depth, dot(offset, up) / depth] as const;
    });
    const [across, above] = [middle(seen.map(([x]) => x)) * distance, middle(seen.map(([, y]) => y)) * distance];
    const moved = target.map((value, i) => value + (right[i] ?? 0) * across + (up[i] ?? 0) * above) as Vec3;
    // Sliding along the line of sight does not change the picture: use it to stay at the same height.
    const slide = back[1] === 0 ? 0 : (frame.target[1] - moved[1]) / back[1];
    target = [moved[0] + back[0] * slide, moved[1] + back[1] * slide, moved[2] + back[2] * slide];
  }
  return { ...frame, target };
}

/**
 * Sideways camera offset, in metres, that puts the target in the middle of the uncovered part.
 * Signs follow camera-controls' setFocalOffset: +x moves the camera right, +y moves it down.
 */
export function focalShift(size: Size, insets: Insets, distance: number): [number, number] {
  const metresPerPixel = distance / pixelsPerTangent(size);
  const [centreX, centreY] = freeCentre(insets);
  return [-centreX * metresPerPixel, centreY * metresPerPixel];
}

/** How far two fingers turned, from one angle between them to the next. The short way round. */
export function twistBetween(before: number, after: number): number {
  return Math.atan2(Math.sin(after - before), Math.cos(after - before));
}
