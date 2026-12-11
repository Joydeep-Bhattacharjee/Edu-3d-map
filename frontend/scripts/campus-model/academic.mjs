/**
 * The academic building: three red roofs. Outline from the satellite image; the atrium, stairs and
 * library from the photos. Heights and most of the inside are estimates.
 */
import { DetailedPart as Part } from "./details.mjs";
import { FLOOR, mix } from "./kit.mjs";

export const ORIGIN = { e: -62.8, n: -21.5 };

const WEST = { e: [-92.5, -65.3], n: [-31.3, -3] };
const MID = { e: [-65.3, -48.8], n: [-35.3, -8.2] };
const EAST = { e: [-48.8, -33.4], n: [-39.8, -12.2] };
const CORRIDOR = [-25, -21]; // from the courtyard to the atrium
const VOID = { e: [-62.6, -52], n: [-29, -20.4] }; // the atrium is open to the roof here
const LIBRARY_N = -20.4;
/** The first-floor library is as wide as the atrium, with a corridor on each side: photos 56, 58 and 59. */
const LIBRARY = { e: VOID.e, n: [LIBRARY_N, MID.n[1]] };
const LIBRARY_DOOR = [-19.9, -17.6]; // in its east wall, by the front desk
/** The main stairs rise to the gallery on the west side of the atrium: photos 49 and 56. */
const STAIRS = { e: [VOID.e[0] + 8, VOID.e[0]], n: [-28.8, -25.6] };

function plates(part, level) {
  const h = [level * FLOOR, level * FLOOR + 0.2];
  part.box("stone", WEST.e, WEST.n, h);
  if (level < 2) part.box("stone", EAST.e, EAST.n, h);
  if (level === 0) {
    part.box("stone", MID.e, MID.n, h);
    return;
  }
  if (level === 2) {
    part.box("wood", MID.e, [LIBRARY_N, MID.n[1]], h);
    return;
  }
  part.box("wood", LIBRARY.e, LIBRARY.n, h);
  part.box("stone", MID.e, [MID.n[0], VOID.n[0]], h);
  for (const e of [[MID.e[0], VOID.e[0]], [VOID.e[1], MID.e[1]]]) part.box("stone", e, [VOID.n[0], MID.n[1]], h);
}

function outerWalls(part, level) {
  const base = level * FLOOR;
  const [w, m, x] = [WEST, MID, EAST];
  part.facade([w.e[0], w.n[0]], [w.e[0], w.n[1]], base);
  part.facade([w.e[0], w.n[1]], [w.e[1], w.n[1]], base);
  part.facade([w.e[1], w.n[1]], [w.e[1], m.n[1]], base, { spacing: 0 });
  part.facade([w.e[0], w.n[0]], [w.e[1], w.n[0]], base);
  if (level === 1) part.glazing([m.e[0], m.n[1]], [m.e[1], m.n[1]], [base + 0.2, base + 3.3], { bay: 1.2 });
  else part.facade([m.e[0], m.n[1]], [m.e[1], m.n[1]], base);
  part.facade([m.e[0], m.n[0]], [m.e[0], w.n[0]], base, { spacing: 0 });
  if (level === 2) {
    part.facade([m.e[1], m.n[0]], [m.e[1], m.n[1]], base, { spacing: 0 });
    part.glazing([m.e[0] + 1, m.n[0]], [m.e[1] - 1, m.n[0]], [base, base + 3.2], { bay: 1.3 });
    return;
  }
  part.facade([x.e[0], x.n[1]], [x.e[1], x.n[1]], base);
  part.facade([x.e[0], x.n[0]], [x.e[1], x.n[0]], base);
  part.facade([x.e[0], x.n[0]], [x.e[0], m.n[0]], base, { spacing: 0 });
  part.facade([x.e[0], x.n[1]], [x.e[0], m.n[1]], base, { spacing: 0 });
  part.facade([x.e[1], x.n[0]], [x.e[1], CORRIDOR[0]], base);
  part.facade([x.e[1], CORRIDOR[1]], [x.e[1], x.n[1]], base);
  if (level === 0) part.facade([m.e[0], m.n[0]], [m.e[1], m.n[0]], base);
  else part.glazing([m.e[0] + 1, m.n[0]], [m.e[1] - 1, m.n[0]], [base + 0.2, base + 3.4], { bay: 1.3 });
}

function innerWalls(part, level) {
  const h = [level * FLOOR + 0.2, level * FLOOR + 2.7];
  part.wall("brick", [WEST.e[1], WEST.n[0]], [WEST.e[1], MID.n[1]], h, 0.25);
  if (level === 2) return;
  part.wall("brick", [EAST.e[0], MID.n[0]], [EAST.e[0], CORRIDOR[0]], h, 0.25);
  part.wall("brick", [EAST.e[0], CORRIDOR[1]], [EAST.e[0], EAST.n[1]], h, 0.25);
  for (const n of CORRIDOR) {
    const [from, door, to] = [-47, level === 0 ? -38.3 : -36, -36];
    part.wall("brick", [from, n], [door, n], [h[0], h[0] + 0.5], 0.3);
    part.glazing([from, n], [door, n], [h[0] + 0.5, h[1]], { bay: 1.4 });
    if (door < to) part.openDoors([door, n], [to, n], h, [0, n === CORRIDOR[0] ? -1 : 1]);
  }
}

/** The two computer rooms beside the corridor. */
function computerRoom(part, [n0, n1]) {
  part.wall("pink", [-47, n0], [-47, n1], [0.2, 2.6], 0.16);
  part.wall("cream", [-36, n0], [-36, n1], [0.2, 2.6], 0.16);
  for (let row = 0; row < 3; row += 1) {
    const n = n0 + 1.6 + row * 2;
    part.box("wood", [-45.5, -37.5], [n, n + 0.8], [0.2, 0.95]);
    for (let seat = 0; seat < 6; seat += 1) {
      const e = -45 + seat * 1.35;
      part.box("black", [e, e + 0.6], [n + 0.35, n + 0.45], [1, 1.4]);
      part.box("black", [e, e + 0.5], [n - 0.8, n - 0.35], [0.2, 0.7]);
    }
  }
}

/** A wooden door with a window above it, in a wall that runs north to south. */
function door(part, e, n, base) {
  part.box("wood", [e - 0.22, e + 0.22], [n - 0.55, n + 0.55], [base + 0.2, base + 2.2]);
  part.box("glass", [e - 0.2, e + 0.2], [n - 0.55, n + 0.55], [base + 2.25, base + 2.7]);
  part.box("white", [e - 0.25, e + 0.25], [n - 0.2, n + 0.2], [base + 1.6, base + 1.72]);
}

function groundFloor(part) {
  for (const n of [-27.5, -24, -18.5]) door(part, WEST.e[1], n, 0);
  for (const n of [-28.5, -18.5, -15.5]) door(part, EAST.e[0], n, 0);
  for (let i = 0; i < 8; i += 1) part.blob("black", [-63 + (i % 4) * 3.6, -18.5 + Math.floor(i / 4) * 4, 2.6], 0.32);
  computerRoom(part, [CORRIDOR[1] + 0.4, EAST.n[1] - 0.4]);
  computerRoom(part, [CORRIDOR[0] - 7.8, CORRIDOR[0] - 0.4]);
  part.box("stoneDark", [-64.6, -50.5], [-20, -11], [0.2, 0.24]); // sitting area under the library
  for (let row = 0; row < 4; row += 1) {
    for (let seat = 0; seat < 7; seat += 1) part.box("black", [-61 + seat * 1.1, -60.4 + seat * 1.1], [-18.5 + row * 1.2, -17.9 + row * 1.2], [0.24, 0.8]);
  }
  ["green", "red", "blue", "green"].forEach((color, i) => part.box(color, [-53.2 + i * 0.7, -52.8 + i * 0.7], [-13, -12.6], [0.24, 0.9]));
  for (const e of [-64, -50]) part.box("brick", [e - 0.4, e + 0.4], [-20.8, -20], [0.2, FLOOR]);
  part.box("brick", [-57.4, -56.6], [-20.8, -20], [0.2, 0.9]); // a steel column on a low brick foot: photos 55 and 57
  part.box("black", [-57.15, -56.85], [-20.55, -20.25], [0.9, FLOOR]);
  part.openDoors([EAST.e[1], CORRIDOR[0]], [EAST.e[1], CORRIDOR[1]], [0.2, 2.9], [-1, 0]);
  const [foot, top] = STAIRS.e;
  const middle = (STAIRS.n[0] + STAIRS.n[1]) / 2;
  part.stairs("black", [foot, middle, 0.2], [top, middle, FLOOR + 0.2], STAIRS.n[1] - STAIRS.n[0], 16);
  for (const n of [STAIRS.n[0] - 0.1, STAIRS.n[1] + 0.1]) part.beam("wood", [foot, n, 1.2], [top, n, FLOOR + 1.2], 0.12, 0.12);
  part.wall("brick", [foot, VOID.n[0] - 0.1], [top, VOID.n[0] - 0.1], [0.2, FLOOR], 0.2);
}

function library(part, base) {
  const [a, b] = [[MID.e[0], LIBRARY_N], [MID.e[1], LIBRARY_N]];
  part.wall("brick", a, b, [base + 0.2, base + 0.9], 0.3);
  part.glazing(a, b, [base + 0.9, base + 2.9], { bay: 1.4 });
  for (let row = 0; row < 5; row += 1) part.box("book", [-62.5 + row * 2.6, -61.9 + row * 2.6], [-17.5, -11], [base + 0.2, base + 2]);
}

function firstFloorLibrary(part) {
  const [[west, east], [south, north]] = [LIBRARY.e, LIBRARY.n];
  const h = [FLOOR + 0.2, FLOOR + 3.4];
  part.wall("brick", [west, south], [east, south], [h[0], FLOOR + 0.9], 0.3);
  part.glazing([west, south], [east, south], [FLOOR + 0.9, FLOOR + 2.9], { bay: 1.4 });
  part.wall("brick", [west, south], [west, north], h, 0.25);
  part.box("brick", [east - 0.3, east + 0.3], [south - 0.3, LIBRARY_DOOR[0]], h);
  part.wall("brick", [east, LIBRARY_DOOR[1]], [east, north], h, 0.25);
  part.wall("brick", [east, LIBRARY_DOOR[0]], [east, LIBRARY_DOOR[1]], [FLOOR + 2.7, h[1]], 0.25);
  part.openDoors([east, LIBRARY_DOOR[0]], [east, LIBRARY_DOOR[1]], [h[0], FLOOR + 2.6], [-1, 0]);
  part.box("wood", [-57.6, -54.4], [-19.3, -18.6], [h[0], FLOOR + 1.3]); // the front desk
  for (let row = 0; row < 2; row += 1) {
    for (let col = 0; col < 3; col += 1) {
      const [e, n] = [-61.4 + col * 3, -15.6 + row * 3.2];
      part.box("wood", [e, e + 1.8], [n, n + 0.9], [FLOOR + 0.9, FLOOR + 1]);
      part.box("black", [e + 0.8, e + 1], [n + 0.35, n + 0.55], [h[0], FLOOR + 0.9]);
      for (const seat of [e + 0.2, e + 1.1]) {
        for (const side of [n - 0.6, n + 1.05]) part.box("white", [seat, seat + 0.45], [side, side + 0.45], [h[0], FLOOR + 0.65]);
      }
    }
  }
}

function firstFloor(part) {
  firstFloorLibrary(part);
  for (const n of [-27.5, -23.5]) door(part, WEST.e[1], n, FLOOR);
  for (const n of [-28.5, -17.5]) door(part, EAST.e[0], n, FLOOR);
  for (const n of [-33, -13.5]) part.wall("pink", [-47, n], [-36, n], [FLOOR + 0.2, FLOOR + 2.6], 0.16);
  const base = FLOOR + 0.2;
  const [[west, east], [south, north]] = [VOID.e, VOID.n];
  // Around the atrium, with a gap where the stairs come up.
  for (const [a, b] of [[[west, north], [west, STAIRS.n[1] + 0.1]], [[west, south], [east, south]], [[east, south], [east, north]]]) {
    part.wall("glass", a, b, [base, base + 0.95], 0.06);
    part.beam("wood", [...a, base + 1], [...b, base + 1], 0.14, 0.1);
  }
}

function slopingRoof(part, name, [low0, high0, high1, low1], seams) {
  part.plate(name, [low0, high0, high1, low1], 0.22);
  for (let i = 1; i < seams; i += 1) {
    const [from, to] = [mix(low0, low1, i / seams), mix(high0, high1, i / seams)];
    part.beam("roofSeam", [from[0], from[1], from[2] + 0.04], [to[0], to[1], to[2] + 0.04], 0.1, 0.06);
  }
}

function roofs(part) {
  // West: a wide gable with a raised ridge, running north to south.
  part.gable("cream", [[-92.6, 10.2], [-84.2, 12.1], [-84.2, 12.7], [-80, 13.5], [-75.2, 12.7], [-75.2, 12.1], [-66, 10.2]], "north", [-31.3, -3]);
  const [s, n] = [-32, -2.3];
  slopingRoof(part, "roof", [[-93.3, s, 10.3], [-84.2, s, 12.4], [-84.2, n, 12.4], [-93.3, n, 10.3]], 14);
  slopingRoof(part, "roof", [[-65.4, s, 10.3], [-75.2, s, 12.4], [-75.2, n, 12.4], [-65.4, n, 10.3]], 14);
  slopingRoof(part, "roofLight", [[-84.8, s, 12.9], [-80, s, 13.9], [-80, n, 13.9], [-84.8, n, 12.9]], 14);
  slopingRoof(part, "roof", [[-74.6, s, 12.9], [-80, s, 13.9], [-80, n, 13.9], [-74.6, n, 12.9]], 14);
  // Middle: the atrium, highest, with glass in its gable.
  part.gable("cream", [[-35.2, 10.2], [-20.4, 14.4], [-8.3, 10.4]], "east", [-65.2, -48.9]);
  part.gable("glassDark", [[-32.6, 10.5], [-20.8, 13.8], [-20.8, 10.5]], "east", [-48.95, -48.75]);
  slopingRoof(part, "roofLight", [[-65.6, -36, 10.2], [-65.6, -20.4, 14.7], [-48.3, -20.4, 14.7], [-48.3, -36, 10.2]], 9);
  slopingRoof(part, "roof", [[-65.6, -7.6, 10.4], [-65.6, -20.4, 14.7], [-48.3, -20.4, 14.7], [-48.3, -7.6, 10.4]], 9);
  for (const [north, h] of [[-36, 10.15], [-7.6, 10.35]]) part.beam("white", [-48.2, north, h], [-48.2, -20.4, 14.65], 0.2, 0.45);
  // East: two storeys, falling gently toward the courtyard.
  part.gable("cream", [[-48.8, 6.8], [-48.8, 8.5], [-33.4, 7.1], [-33.4, 6.8]], "north", [-39.8, -12.2]);
  slopingRoof(part, "roof", [[-32.6, -40.4, 7.2], [-48.9, -40.4, 8.75], [-48.9, -11.6, 8.75], [-32.6, -11.6, 7.2]], 14);
}

export function academicBuilding() {
  const parts = [0, 1, 2].map((level) => {
    const part = new Part(`ACAD_F${level}`, ORIGIN);
    plates(part, level);
    outerWalls(part, level);
    innerWalls(part, level);
    return part;
  });
  groundFloor(parts[0]);
  firstFloor(parts[1]);
  library(parts[2], 2 * FLOOR);
  const roof = new Part("ACAD_F3", ORIGIN);
  roofs(roof);
  return [...parts, roof];
}
