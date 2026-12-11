/** Someone walking on the campus: where they stand, where they look, and how that changes from frame to frame. */
import type { Vec3 } from "./sceneMath";
import type { WalkGrid } from "./walkGrid";
import { findRoute, floorOnRay, standNear, stride } from "./walkGrid";

export const EYE_HEIGHT = 1.6; // metres

/** What the keys and buttons ask for. Each number is -1 to 1. */
export type Motion = { forward: number; sideways: number; turn: number; isRunning: boolean };
export const STILL: Motion = { forward: 0, sideways: 0, turn: 0, isRunning: false };

type Route = {
  points: readonly Vec3[];
  /** Metres from the start to each point. */
  marks: readonly number[];
  gone: number;
  /** Which way to look on arrival. */
  yaw: number;
};

export type Walker = {
  /** Where the feet are. */
  at: Vec3;
  /** Where the eyes are: they follow the feet a moment later, so stairs feel smooth. */
  eye: Vec3;
  /** Radians. 0 looks north, and left is positive, as three.js turns a camera. */
  yaw: number;
  pitch: number;
  route: Route | null;
};

const WALK_SPEED = 2.8; // metres a second
const RUN_SPEED = 5.5;
const ROUTE_SPEED = 3.6;
const TURN_SPEED = 1.7; // radians a second
const STEEPEST_LOOK = 1.3;
const LOOK_AHEAD = 2.5; // metres along the route
const EYE_EASE = 10; // a second: higher follows faster
const TURN_EASE = 4;
const PITCH_EASE = 3;
const SETTLED = 0.003;
const FACING = 0.02;
const FARTHEST_AIM = 80; // metres that a tap can send someone
const AIM_MARGIN = 0.3; // metres past a wall that still count as its foot
const AIM_BACK = 0.8; // metres to stand back from a wall that was tapped, so it does not fill the view
const NEAR_ENOUGH = 0.4; // metres: a tap this close is where one already is

/** The turn that looks along a direction. */
export function facing([x, , z]: Vec3): number {
  return Math.atan2(-x, -z);
}

const eyesOver = ([x, y, z]: Vec3): Vec3 => [x, y + EYE_HEIGHT, z];
const ease = (rate: number, seconds: number): number => 1 - Math.exp(-rate * seconds);
const mix = (a: Vec3, b: Vec3, share: number): Vec3 => [a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share, a[2] + (b[2] - a[2]) * share];

/** The shorter way round, -π to π. */
function wrapped(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

export function standAt(at: Vec3, yaw: number): Walker {
  return { at, eye: eyesOver(at), yaw, pitch: 0, route: null };
}

export function turnedBy(walker: Walker, yaw: number, pitch: number): Walker {
  return { ...walker, yaw: walker.yaw + yaw, pitch: Math.max(-STEEPEST_LOOK, Math.min(STEEPEST_LOOK, walker.pitch + pitch)) };
}

/** Sends the walker along a route, to look toward `yaw` at the end of it. */
export function walkTo(walker: Walker, points: readonly Vec3[], yaw: number): Walker {
  const marks = points.reduce<number[]>((sofar, point, i) => {
    const before = points[i - 1];
    return [...sofar, before ? (sofar[i - 1] as number) + Math.hypot(...point.map((value, k) => value - (before[k] as number))) : 0];
  }, []);
  return { ...walker, route: { points, marks, gone: 0, yaw } };
}

const distance = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/**
 * Where a tap on the picture sends the walker: the floor the line of sight comes down on, or, when it meets a wall
 * or a ceiling first, the floor in front of that. `hit` is the first solid thing on the line, if any.
 */
export function aimAt(grid: WalkGrid, walker: Walker, from: Vec3, direction: Vec3, hit: Vec3 | null): Vec3 | null {
  const toHit = hit ? distance(hit, from) : Infinity;
  const floor = floorOnRay(grid, from, direction, Math.min(FARTHEST_AIM, toHit + AIM_MARGIN));
  if (floor) return floor;
  if (!hit || toHit > FARTHEST_AIM) return null;
  const back = mix(hit, from, Math.min(1, AIM_BACK / Math.max(toHit, 1e-6)));
  const isAbove = hit[1] > from[1]; // a ceiling: the floor above it is not where one meant to go
  return (isAbove ? null : standNear(grid, back)) ?? standNear(grid, [back[0], walker.at[1], back[2]]);
}

/**
 * Sets off on foot to a spot that was tapped, to look on in the same direction at the end: the way from here to
 * there as the crow flies, not the last bend of the route, which leans toward the middle of a corridor and would
 * turn one a little more toward a wall at every tap. Null when there is no way there.
 */
export function headTo(walker: Walker, grid: WalkGrid, goal: Vec3): Walker | null {
  if (distance(goal, walker.at) < NEAR_ENOUGH) return walker;
  const route = findRoute(grid, walker.at, goal);
  if (!route) return null;
  return walkTo(walker, route, facing([goal[0] - walker.at[0], 0, goal[2] - walker.at[2]]));
}

export function isStill({ at, eye, route }: Walker): boolean {
  return route === null && eyesOver(at).every((value, i) => Math.abs(value - (eye[i] as number)) < SETTLED);
}

function pointAlong({ points, marks }: Route, metres: number): Vec3 {
  const next = marks.findIndex((mark) => mark >= metres);
  const [a, b] = [points[next - 1], points[next]];
  if (next === -1 || !b) return points.at(-1) as Vec3;
  if (!a) return b;
  const from = marks[next - 1] as number;
  return mix(a, b, (metres - from) / Math.max(1e-6, (marks[next] as number) - from));
}

function follow(walker: Walker, route: Route, seconds: number): Walker {
  const length = route.marks.at(-1) ?? 0;
  const isThere = route.gone >= length;
  const ahead = pointAlong(route, route.gone + LOOK_AHEAD).map((value, i) => value - (walker.at[i] as number)) as Vec3;
  const distance = Math.hypot(ahead[0], ahead[2]);
  const isTooClose = distance < 0.1; // to tell a direction
  const wanted = isThere ? route.yaw : isTooClose ? walker.yaw : facing(ahead);
  const turn = wrapped(wanted - walker.yaw);
  const slope = isThere || isTooClose ? 0 : Math.atan2(ahead[1], distance) / 2; // eyes up on stairs
  const yaw = walker.yaw + turn * ease(TURN_EASE, seconds);
  const pitch = walker.pitch + (slope - walker.pitch) * ease(PITCH_EASE, seconds);
  if (isThere) return { ...walker, yaw, pitch, route: Math.abs(turn) < FACING ? null : route };
  // Nobody walks sideways: turn first, then go.
  const gone = Math.min(length, route.gone + ROUTE_SPEED * Math.max(0.05, Math.cos(turn)) * seconds);
  return { ...walker, yaw, pitch, at: pointAlong(route, gone), route: { ...route, gone } };
}

function steer(walker: Walker, grid: WalkGrid, { forward, sideways, turn, isRunning }: Motion, seconds: number): Walker {
  const yaw = walker.yaw + turn * TURN_SPEED * seconds;
  const metres = ((isRunning ? RUN_SPEED : WALK_SPEED) * seconds) / Math.max(1, Math.hypot(forward, sideways));
  const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
  const at = stride(grid, walker.at, (-sin * forward + cos * sideways) * metres, (-cos * forward - sin * sideways) * metres);
  return { ...walker, yaw, at, route: null };
}

/** The walker a moment later. Steering takes over from a route. */
export function moveOn(walker: Walker, grid: WalkGrid, motion: Motion, seconds: number): Walker {
  const isSteered = motion.forward !== 0 || motion.sideways !== 0 || motion.turn !== 0;
  let next = walker;
  if (isSteered) next = steer(walker, grid, motion, seconds);
  else if (walker.route) next = follow(walker, walker.route, seconds);
  return { ...next, eye: mix(next.eye, eyesOver(next.at), ease(EYE_EASE, seconds)) };
}

const KEYS: Readonly<Record<string, Partial<Motion>>> = {
  KeyW: { forward: 1 },
  ArrowUp: { forward: 1 },
  KeyS: { forward: -1 },
  ArrowDown: { forward: -1 },
  KeyA: { sideways: -1 },
  KeyD: { sideways: 1 },
  ArrowLeft: { turn: 1 },
  ArrowRight: { turn: -1 },
  ShiftLeft: { isRunning: true },
  ShiftRight: { isRunning: true },
};

/** Keys are named by where they are, so W A S D works on every keyboard. */
export function isWalkingKey(code: string): boolean {
  return code in KEYS;
}

/** What the held keys and the buttons on the screen ask for together. */
export function motionOf(codes: Iterable<string>, buttons: Motion): Motion {
  const parts = [buttons, ...[...codes].map((code) => KEYS[code] ?? {})];
  const total = (axis: "forward" | "sideways" | "turn") => Math.max(-1, Math.min(1, parts.reduce((sum, part) => sum + (part[axis] ?? 0), 0)));
  return { forward: total("forward"), sideways: total("sideways"), turn: total("turn"), isRunning: parts.some((part) => part.isRunning) };
}

const NEARBY = 9; // metres
const SAME_FLOOR = 1.6;

/** Which place someone is at: the closest one on their floor. */
export function placeNear(places: readonly { x: number; y: number; z: number }[], [x, y, z]: Vec3): number | null {
  let best: number | null = null;
  let least = NEARBY;
  places.forEach((place, i) => {
    const away = Math.hypot(place.x - x, place.z - z);
    if (away < least && Math.abs(place.y - EYE_HEIGHT - y) < SAME_FLOOR) [best, least] = [i, away];
  });
  return best;
}
