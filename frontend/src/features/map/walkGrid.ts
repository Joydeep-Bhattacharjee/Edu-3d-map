/** Where a person can stand on the campus, and the way from one place to another. */
import type { Vec3 } from "./sceneMath";

/** Written by scripts/campus-model/walkable.mjs. */
export interface WalkFile {
  /** Metres along one side of a cell. */
  cell: number;
  west: number;
  north: number;
  columns: number;
  rows: number;
  /** Height 1 in a layer, and how much higher each next one is. */
  lowest: number;
  rise: number;
  /** Base64 pairs of bytes: how many cells in a row, less one, and their height. 0 is "no floor". */
  layers: string[];
}

export interface WalkGrid extends Omit<WalkFile, "layers"> {
  /** Layer by layer, row by row: the height of the floor in metres. NaN where there is none. */
  heights: Float32Array;
  layers: number;
}

const HIGHEST_STEP = 0.45; // metres, as in walkable.mjs
const REACH = 3; // metres to look around for a place to stand
/** When the way ahead is blocked, try a little to each side, so one slides along walls. */
const SWERVES = [0.35, -0.35, 0.7, -0.7, 1.05, -1.05];

function unpack(layer: string, cells: number): Uint8Array {
  const packed = Uint8Array.from(atob(layer), (c) => c.charCodeAt(0));
  const heights = new Uint8Array(cells);
  let at = 0;
  for (let i = 0; i + 1 < packed.length; i += 2) {
    const run = (packed[i] ?? 0) + 1;
    heights.fill(packed[i + 1] ?? 0, at, at + run);
    at += run;
  }
  if (at !== cells) throw new Error("Not a floor plan: it has the wrong number of cells");
  return heights;
}

export function decodeWalk({ layers, ...plan }: WalkFile): WalkGrid {
  if (!Array.isArray(layers) || ![plan.cell, plan.columns, plan.rows, plan.lowest, plan.rise].every(Number.isFinite)) {
    throw new Error("Not a floor plan");
  }
  const cells = plan.columns * plan.rows;
  const heights = new Float32Array(cells * layers.length);
  layers.forEach((layer, l) => {
    unpack(layer, cells).forEach((height, i) => {
      heights[l * cells + i] = height === 0 ? Number.NaN : plan.lowest + (height - 1) * plan.rise;
    });
  });
  return { ...plan, heights, layers: layers.length };
}

/** A floor of one cell: its place in `heights`. */
type Node = number;
const NOWHERE: Node = -1;

/** The floor of a cell that one can step onto from height `y`. */
function nodeNear(grid: WalkGrid, column: number, row: number, y: number, reach = HIGHEST_STEP): Node {
  if (column < 0 || row < 0 || column >= grid.columns || row >= grid.rows) return NOWHERE;
  const cells = grid.columns * grid.rows;
  let best = NOWHERE;
  let least = reach;
  for (let node = row * grid.columns + column; node < grid.heights.length; node += cells) {
    const step = Math.abs((grid.heights[node] as number) - y);
    if (step <= least) [best, least] = [node, step];
  }
  return best;
}

const columnAt = (grid: WalkGrid, x: number): number => Math.floor((x - grid.west) / grid.cell);
const rowAt = (grid: WalkGrid, z: number): number => Math.floor((z - grid.north) / grid.cell);

function middleOf(grid: WalkGrid, node: Node): Vec3 {
  const cell = node % (grid.columns * grid.rows);
  return [grid.west + ((cell % grid.columns) + 0.5) * grid.cell, grid.heights[node] as number, grid.north + (Math.floor(cell / grid.columns) + 0.5) * grid.cell];
}

/** The height of the floor at a place, for someone whose feet are at `y`. */
export function floorAt(grid: WalkGrid, x: number, z: number, y: number): number | null {
  const node = nodeNear(grid, columnAt(grid, x), rowAt(grid, z), y);
  return node === NOWHERE ? null : (grid.heights[node] as number);
}

/** The closest place to stand. */
export function standNear(grid: WalkGrid, [x, y, z]: Vec3): Vec3 | null {
  const here = floorAt(grid, x, z, y);
  if (here !== null) return [x, here, z];
  const [column, row, reach] = [columnAt(grid, x), rowAt(grid, z), Math.ceil(REACH / grid.cell)];
  let best: Vec3 | null = null;
  let least = REACH;
  for (let r = row - reach; r <= row + reach; r += 1) {
    for (let c = column - reach; c <= column + reach; c += 1) {
      const node = nodeNear(grid, c, r, y);
      if (node === NOWHERE) continue;
      const spot = middleOf(grid, node);
      const away = Math.hypot(spot[0] - x, spot[2] - z);
      if (away < least) [best, least] = [spot, away];
    }
  }
  return best;
}

/**
 * Where a line of sight first comes down onto a floor, within `reach` metres. `direction` is one metre long.
 * Walls are not in the plan: the caller stops the line at the first one it meets.
 */
export function floorOnRay(grid: WalkGrid, from: Vec3, direction: Vec3, reach: number): Vec3 | null {
  const step = grid.cell / 2;
  const cells = grid.columns * grid.rows;
  let before = from[1];
  for (let gone = step; gone <= reach; gone += step) {
    const [x, y, z] = from.map((value, i) => value + (direction[i] as number) * gone) as Vec3;
    const [column, row] = [columnAt(grid, x), rowAt(grid, z)];
    const isOnPlan = column >= 0 && row >= 0 && column < grid.columns && row < grid.rows;
    for (let node = row * grid.columns + column; isOnPlan && node < grid.heights.length; node += cells) {
      const height = grid.heights[node] as number; // NaN, where there is no floor, is never crossed
      if (before >= height && y <= height) return [x, height, z];
    }
    before = y;
  }
  return null;
}

/** Where a move over the ground ends: up and down steps, along walls, never through them. */
export function stride(grid: WalkGrid, from: Vec3, dx: number, dz: number): Vec3 {
  const count = Math.max(1, Math.ceil(Math.hypot(dx, dz) / (grid.cell / 2)));
  const [sx, sz] = [dx / count, dz / count];
  const ways: [number, number][] = [
    [sx, sz],
    Math.abs(sx) > Math.abs(sz) ? [sx, 0] : [0, sz],
    Math.abs(sx) > Math.abs(sz) ? [0, sz] : [sx, 0],
    ...SWERVES.map((angle): [number, number] => {
      const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
      return [(sx * cos - sz * sin) * cos, (sx * sin + sz * cos) * cos];
    }),
  ];
  let at = from;
  for (let i = 0; i < count; i += 1) {
    const next = ways.reduce<Vec3 | null>((found, [wx, wz]) => {
      if (found || (wx === 0 && wz === 0)) return found;
      const y = floorAt(grid, at[0] + wx, at[2] + wz, at[1]);
      return y === null ? null : [at[0] + wx, y, at[2] + wz];
    }, null);
    if (!next) return at;
    at = next;
  }
  return at;
}

const AROUND = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1]] as const;

/**
 * Finds the floors one step away, in the order of AROUND. NOWHERE where there is none.
 * Into an array that is used again: a search asks this a hundred thousand times.
 */
function stepsFrom(grid: WalkGrid, node: Node, into: Int32Array): Int32Array {
  const cell = node % (grid.columns * grid.rows);
  const [column, row, y] = [cell % grid.columns, Math.floor(cell / grid.columns), grid.heights[node] as number];
  for (let i = 0; i < AROUND.length; i += 1) {
    const [dc, dr] = AROUND[i] as (typeof AROUND)[number];
    into[i] = nodeNear(grid, column + dc, row + dr, y);
  }
  return into;
}

/** How much longer a step feels beside a wall, and one, two, ... cells away from one. */
const CROWDING = [1.2, 0.8, 0.5, 0.25, 0.1, 0] as const;
const ROOMY = CROWDING.length - 1;

interface Survey {
  /** How many cells each floor is from the nearest wall or drop, up to ROOMY. */
  room: Uint8Array;
  /** Floors with the same number are joined on foot. */
  region: Int32Array;
}
const surveys = new WeakMap<WalkGrid, Survey>();

/** What every search needs to know, worked out once. */
function survey(grid: WalkGrid): Survey {
  const known = surveys.get(grid);
  if (known) return known;
  const { heights } = grid;
  const steps = new Int32Array(AROUND.length);
  const room = new Uint8Array(heights.length).fill(ROOMY);
  const region = new Int32Array(heights.length);
  let edge: Node[] = [];
  let regions = 0;
  for (let first = 0; first < heights.length; first += 1) {
    if (Number.isNaN(heights[first]) || region[first] !== 0) continue;
    regions += 1;
    region[first] = regions;
    const queue = [first];
    for (let node = queue.pop(); node !== undefined; node = queue.pop()) {
      if (stepsFrom(grid, node, steps).includes(NOWHERE)) {
        room[node] = 0;
        edge.push(node);
      }
      for (const next of steps) {
        if (next === NOWHERE || region[next] !== 0) continue;
        region[next] = regions;
        queue.push(next);
      }
    }
  }
  for (let away = 1; away < ROOMY; away += 1) {
    const next: Node[] = [];
    for (const node of edge) {
      for (const beside of stepsFrom(grid, node, steps)) {
        if (beside === NOWHERE || (room[beside] as number) <= away) continue;
        room[beside] = away;
        next.push(beside);
      }
    }
    edge = next;
  }
  const made = { room, region };
  surveys.set(grid, made);
  return made;
}

/** The waiting list of a search: the lowest cost comes out first. */
class Queue {
  private readonly nodes: Node[] = [];
  private readonly costs: number[] = [];

  private set(i: number, node: Node, cost: number): void {
    this.nodes[i] = node;
    this.costs[i] = cost;
  }

  push(node: Node, cost: number): void {
    let i = this.nodes.length;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if ((this.costs[parent] as number) <= cost) break;
      this.set(i, this.nodes[parent] as Node, this.costs[parent] as number);
      i = parent;
    }
    this.set(i, node, cost);
  }

  pop(): Node | undefined {
    const first = this.nodes[0];
    const [node, cost] = [this.nodes.pop(), this.costs.pop()];
    const size = this.nodes.length;
    if (node === undefined || cost === undefined || size === 0) return first;
    let i = 0;
    for (let child = 1; child < size; child = 2 * i + 1) {
      if (child + 1 < size && (this.costs[child + 1] as number) < (this.costs[child] as number)) child += 1;
      if ((this.costs[child] as number) >= cost) break;
      this.set(i, this.nodes[child] as Node, this.costs[child] as number);
      i = child;
    }
    this.set(i, node, cost);
    return first;
  }
}

/** A* over the floors. */
function search(grid: WalkGrid, from: Node, to: Node): Node[] | null {
  const { room, region } = survey(grid);
  if (region[from] !== region[to]) return null;
  const { columns, heights } = grid;
  const cells = columns * grid.rows;
  const [goalColumn, goalRow] = [(to % cells) % columns, Math.floor((to % cells) / columns)];
  const toGo = (node: Node): number => {
    const cell = node % cells;
    return Math.hypot((cell % columns) - goalColumn, Math.floor(cell / columns) - goalRow);
  };
  const costs = new Float32Array(heights.length).fill(Infinity);
  const cameFrom = new Int32Array(heights.length).fill(NOWHERE);
  const isDone = new Uint8Array(heights.length);
  const steps = new Int32Array(AROUND.length);
  const queue = new Queue();
  costs[from] = 0;
  queue.push(from, toGo(from));
  for (let node = queue.pop(); node !== undefined && node !== to; node = queue.pop()) {
    if (isDone[node]) continue;
    isDone[node] = 1;
    stepsFrom(grid, node, steps);
    for (let i = 0; i < AROUND.length; i += 1) {
      const next = steps[i] as Node;
      // A diagonal step needs both cells beside it: no squeezing past a corner.
      if (next === NOWHERE || (i >= 4 && (steps[i - 4] === NOWHERE || steps[(i - 3) % 4] === NOWHERE))) continue;
      const cost = (costs[node] as number) + (i < 4 ? 1 : Math.SQRT2) * (1 + (CROWDING[room[next] as number] as number));
      if (cost >= (costs[next] as number)) continue;
      costs[next] = cost;
      cameFrom[next] = node;
      queue.push(next, cost + toGo(next));
    }
  }
  if (from !== to && cameFrom[to] === NOWHERE) return null;
  const way = [to];
  for (let node = to; node !== from; ) {
    node = cameFrom[node] as Node;
    way.push(node);
  }
  return way.reverse();
}

const SMOOTHING = 3; // points to each side

/** Rounds the corners that come from going cell by cell. */
function smoothed(grid: WalkGrid, points: readonly Vec3[]): Vec3[] {
  return points.map((point, i) => {
    const reach = Math.min(SMOOTHING, i, points.length - 1 - i);
    const near = points.slice(i - reach, i + reach + 1);
    const [x, z] = [0, 2].map((axis) => near.reduce((sum, p) => sum + (p[axis] as number), 0) / near.length) as [number, number];
    const y = floorAt(grid, x, z, point[1]);
    return y === null ? point : [x, y, z];
  });
}

/** The way on foot between two places, or null when there is none. */
export function findRoute(grid: WalkGrid, from: Vec3, to: Vec3): Vec3[] | null {
  const [start, end] = [from, to].map(([x, y, z]) => nodeNear(grid, columnAt(grid, x), rowAt(grid, z), y)) as [Node, Node];
  if (start === NOWHERE || end === NOWHERE) return null;
  const way = search(grid, start, end);
  return way && [from, ...smoothed(grid, way.map((node) => middleOf(grid, node))).slice(1, -1), to];
}
