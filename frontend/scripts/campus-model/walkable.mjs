/**
 * Works out where a person can walk in the campus models, from their triangles: a floor with headroom,
 * within a step of the floor beside it, and an arm's length from walls and edges.
 * src/features/map/walkGrid.ts reads the result.
 */
import { isInside } from "./streets.mjs";

const CELL = 0.25;
const HIGHEST_STEP = 0.45;
const HEADROOM = 1.9;
const STEEPEST = 0.64; // of a floor: the upward part of its normal
const TOUCHING = 0.01;
const SEED_REACH = 2; // metres from a photo spot to the floor it stands for
const SEED_HEIGHT = 0.5; // and up or down: not onto the desk beside it
/** Heights are stored as one byte: 0 is "no floor". */
const LOWEST = -1;
const RISE = 0.125; // up to 30.75 m: the top floor of Novus is at 29 m, on its 5 m plinth
/** Hanging plants, which people brush past. */
const SOFT = new Set(["vine", "leaf"]);
const PLANTS = { TREE: { radius: 0.45, height: 3 }, SHRUB: { radius: 0.3, height: 0.9 } };

/** The part of a polygon on one side of an axis-aligned plane. */
function clip(polygon, axis, limit, side) {
  const kept = [];
  polygon.forEach((a, i) => {
    const b = polygon[(i + 1) % polygon.length];
    const [da, db] = [(a[axis] - limit) * side, (b[axis] - limit) * side];
    if (da >= 0) kept.push(a);
    if (da * db < 0) kept.push(a.map((value, k) => value + ((b[k] - value) * da) / (da - db)));
  });
  return kept;
}

class Field {
  constructor({ x, z }) {
    [this.west, this.north] = [x[0], z[0]];
    this.columns = Math.ceil((x[1] - x[0]) / CELL);
    this.rows = Math.ceil((z[1] - z[0]) / CELL);
    this.solids = Array.from({ length: this.columns * this.rows }, () => []);
  }

  column(x) {
    return Math.min(this.columns - 1, Math.max(0, Math.floor((x - this.west) / CELL)));
  }

  row(z) {
    return Math.min(this.rows - 1, Math.max(0, Math.floor((z - this.north) / CELL)));
  }

  middle(cell) {
    return [this.west + ((cell % this.columns) + 0.5) * CELL, this.north + (Math.floor(cell / this.columns) + 0.5) * CELL];
  }

  /** Every cell that a triangle passes through gets the heights it passes through there. */
  addTriangle(corners) {
    const [[ax, ay, az], [bx, by, bz], [cx, cy, cz]] = corners;
    const normal = [(by - ay) * (cz - az) - (bz - az) * (cy - ay), (bz - az) * (cx - ax) - (bx - ax) * (cz - az), (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)];
    const isFloor = Math.abs(normal[1]) / (Math.hypot(...normal) || 1) > STEEPEST;
    const range = (axis) => [Math.min(...corners.map((c) => c[axis])), Math.max(...corners.map((c) => c[axis]))];
    const [[x0, x1], [z0, z1]] = [range(0), range(2)];
    if (x1 < this.west || z1 < this.north || x0 > this.west + this.columns * CELL || z0 > this.north + this.rows * CELL) return;
    for (let row = this.row(z0); row <= this.row(z1); row += 1) {
      const z = this.north + row * CELL;
      const strip = clip(clip(corners, 2, z, 1), 2, z + CELL, -1);
      if (strip.length < 2) continue;
      const xs = strip.map((c) => c[0]);
      for (let column = this.column(Math.min(...xs)); column <= this.column(Math.max(...xs)); column += 1) {
        const x = this.west + column * CELL;
        const piece = clip(clip(strip, 0, x, 1), 0, x + CELL, -1);
        if (piece.length === 0) continue;
        const heights = piece.map((c) => c[1]);
        this.solids[row * this.columns + column].push({ low: Math.min(...heights), high: Math.max(...heights), isFloor });
      }
    }
  }

  addPost(x, z, radius, [low, high]) {
    for (let row = this.row(z - radius); row <= this.row(z + radius); row += 1) {
      for (let column = this.column(x - radius); column <= this.column(x + radius); column += 1) {
        this.solids[row * this.columns + column].push({ low, high, isFloor: false });
      }
    }
  }

  addPart(part) {
    const [dx, dz] = [part.origin.e, -part.origin.n];
    for (const [name, pieces] of part.pieces) {
      if (SOFT.has(name)) continue;
      for (const { attributes: { position } } of pieces) {
        const corner = (i) => [position.getX(i) + dx, position.getY(i), position.getZ(i) + dz];
        for (let i = 0; i < position.count; i += 3) this.addTriangle([corner(i), corner(i + 1), corner(i + 2)]);
      }
    }
    for (const { kind, at: [x, y, z] } of part.plants) {
      const { radius, height } = PLANTS[kind];
      this.addPost(x + dx, z + dz, radius, [y - 0.2, y + height]);
    }
  }
}

/** The floors of one cell, lowest first, with the height of whatever hangs above each. */
function floorsOf(solids) {
  const merged = [];
  for (const { low, high, isFloor } of [...solids].sort((a, b) => a.low - b.low)) {
    const last = merged.at(-1);
    if (!last || low > last.high + TOUCHING) merged.push({ low, high, isFloor });
    else if (high > last.high + TOUCHING) Object.assign(last, { high, isFloor });
    else if (high > last.high - TOUCHING) last.isFloor ||= isFloor;
  }
  return merged.flatMap(({ high, isFloor }, i) => {
    const ceiling = merged[i + 1]?.low ?? Infinity;
    return isFloor && ceiling - high >= HEADROOM ? [{ height: high, ceiling }] : [];
  });
}

const isStep = (a, b) => Math.abs(a.height - b.height) <= HIGHEST_STEP && Math.min(a.ceiling, b.ceiling) - Math.max(a.height, b.height) >= HEADROOM;

const AROUND = [-1, 0, 1].flatMap((dr) => [-1, 0, 1].flatMap((dc) => (dr || dc ? [[dc, dr]] : [])));

function neighbours(field, cell) {
  const [column, row] = [cell % field.columns, Math.floor(cell / field.columns)];
  return AROUND.map(([dc, dr]) => {
    const [c, r] = [column + dc, row + dr];
    return c < 0 || r < 0 || c >= field.columns || r >= field.rows ? -1 : r * field.columns + c;
  });
}

/** Keeps the floors that are clear of walls and drops on every side. */
function clearOfEdges(field, floors) {
  return floors.map((here, cell) => {
    if (here.length === 0) return here;
    const beside = neighbours(field, cell);
    return here.filter((floor) => beside.every((other) => other >= 0 && floors[other].some((f) => isStep(floor, f))));
  });
}

function nearestFloor(field, floors, [x, y, z]) {
  let best = null;
  const reach = Math.ceil(SEED_REACH / CELL);
  const [column, row] = [field.column(x), field.row(z)];
  for (let r = Math.max(0, row - reach); r <= Math.min(field.rows - 1, row + reach); r += 1) {
    for (let c = Math.max(0, column - reach); c <= Math.min(field.columns - 1, column + reach); c += 1) {
      const away = Math.hypot(c - column, r - row) * CELL;
      for (const floor of floors[r * field.columns + c]) {
        if (Math.abs(floor.height - y) < SEED_HEIGHT && away < (best?.away ?? SEED_REACH)) best = { cell: r * field.columns + c, floor, away };
      }
    }
  }
  return best;
}

/** Everywhere that can be walked to from one place. Adds to `reached`. */
function walkFrom(field, floors, start, reached) {
  const queue = [start];
  reached.add(start.floor);
  while (queue.length > 0) {
    const { cell, floor } = queue.pop();
    for (const other of neighbours(field, cell)) {
      if (other < 0) continue;
      for (const next of floors[other]) {
        if (reached.has(next) || !isStep(floor, next)) continue;
        reached.add(next);
        queue.push({ cell: other, floor: next });
      }
    }
  }
}

/** A height as one byte. 0 is kept for "no floor". */
function heightByte(height) {
  const byte = Math.round((height - LOWEST) / RISE) + 1;
  if (byte < 1 || byte > 255) throw new Error(`A floor at ${height} m does not fit in walk.json: change LOWEST or RISE`);
  return byte;
}

/** Pairs of bytes: how many cells in a row (less one), and their height. */
function packed(layer) {
  const bytes = [];
  for (let i = 0; i < layer.length; ) {
    let run = 1;
    while (run < 256 && layer[i + run] === layer[i]) run += 1;
    bytes.push(run - 1, layer[i]);
    i += run;
  }
  return Buffer.from(bytes).toString("base64");
}

/**
 * @param parts every Part of the campus
 * @param stops the photo spots, as in backend/data/edu_main.json. The first is where walks start.
 * @param grounds outlines [east, north] to stay inside
 */
export function bakeWalk(parts, stops, grounds, eyeHeight) {
  const corners = grounds.flat();
  const ends = (values) => [Math.floor(Math.min(...values)), Math.ceil(Math.max(...values))];
  const field = new Field({ x: ends(corners.map(([e]) => e)), z: ends(corners.map(([, n]) => -n)) });
  for (const part of parts) field.addPart(part);
  const floors = clearOfEdges(field, field.solids.map((solids, cell) => {
    const [x, z] = field.middle(cell);
    return solids.length > 0 && grounds.some((outline) => isInside(outline, [x, -z])) ? floorsOf(solids) : [];
  }));

  const seeds = stops.map(({ name, x, y, z }) => ({ name, at: nearestFloor(field, floors, [x, y - eyeHeight, z]) }));
  const reached = new Set();
  let onFoot = null; // what the first stop can reach
  const report = [];
  for (const { name, at } of seeds) {
    if (!at) throw new Error(`${name}: there is no floor to stand on at that stop of the tour`);
    if (!reached.has(at.floor)) walkFrom(field, floors, at, reached);
    onFoot ??= new Set(reached);
    if (!onFoot.has(at.floor)) report.push(`${name}: cut off from the start`);
  }

  const kept = floors.map((here) => here.filter((floor) => reached.has(floor)));
  const depth = kept.reduce((most, here) => Math.max(most, here.length), 0);
  const layers = Array.from({ length: depth }, (_, i) => packed(kept.map((here) => (here[i] ? heightByte(here[i].height) : 0))));
  return { file: { cell: CELL, west: field.west, north: field.north, columns: field.columns, rows: field.rows, lowest: LOWEST, rise: RISE, layers }, report };
}
