/** Everything around the buildings: ground, road, canopy, amphitheatre, lawn and trees. Places from the satellite image. */
import { DetailedPart as Part } from "./details.mjs";
import { mix, seeded } from "./kit.mjs";
import { OUTLINE as NOVUS } from "./novus.mjs";
import { novusCourt } from "./novusCourt.mjs";
import { COMPLEX } from "./novusFrame.mjs";
import { ROAD_GAP, novusGate } from "./novusGate.mjs";
import { isInside, streets } from "./streets.mjs";

const ORIGIN = { e: 0, n: 0 };
const HILL = 3.4; // the campus gate and the kiosk stand about one storey above the plaza

export const CAMPUS = [
  [-98, 3], [-48, 2], [-36, 2], [-34, 14], [-25, 18], [-13, 38], [20, 38], [22.7, 41], [45.1, 36.3], [44.1, 22.5], [47, 12.7], [43.4, -6.5], [62, -8], [95, -22], [85, -70], [58, -67], [-10, -55], [-32, -50], [-37, -45], [-66, -41], [-98, -37],
];
/** Where the campus road comes down from the gate to the streets. */
export const APPROACH = [[4, 36], [24, 36], [30, 80], [8, 80]];
const ROAD = [[19, 78, -0.15], [15.5, 54, 2], [13.6, 36, HILL], [12, 28, 3.1], [9.4, 14, 1.9], [6.6, 2, 0.8], [4.4, -8, 0.2], [2.8, -15, 0.06]];
const ROAD_HALF = 4;
const AMPHITHEATRE = [-27.7, -3.2];

function roadEdges() {
  return ROAD.map(([e, n, h], i) => {
    const [a, b] = [ROAD[Math.max(0, i - 1)], ROAD[Math.min(ROAD.length - 1, i + 1)]];
    const run = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const side = [(b[1] - a[1]) / run, -(b[0] - a[0]) / run];
    return [[e + side[0] * ROAD_HALF, n + side[1] * ROAD_HALF, h], [e - side[0] * ROAD_HALF, n - side[1] * ROAD_HALF, h]];
  });
}

/** The height of the road where it passes `north`. */
function roadHeight(north) {
  const i = Math.max(0, ROAD.findIndex(([, n]) => n < north) - 1);
  const [[, n0, h0], [, n1, h1]] = [ROAD[i], ROAD[Math.min(i + 1, ROAD.length - 1)]];
  return n0 === n1 ? h0 : h0 + ((h1 - h0) * (north - n0)) / (n1 - n0);
}

/** The shares of an edge from `start` to `end` left after the gap for the steps up to the ID building. */
function besideGap(from, to, [start, end]) {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const t = ((ROAD_GAP.at[0] - from[0]) * (to[0] - from[0]) + (ROAD_GAP.at[1] - from[1]) * (to[1] - from[1])) / length ** 2;
  const away = Math.hypot(...mix(from, to, t).slice(0, 2).map((value, k) => value - ROAD_GAP.at[k]));
  const [cut0, cut1] = [t - ROAD_GAP.half / length, t + ROAD_GAP.half / length];
  if (away > 1 || cut1 < start || cut0 > end) return [[start, end]];
  return [[start, cut0], [cut1, end]].filter(([a, b]) => b - a > 0.01);
}

function road(part) {
  const edges = roadEdges();
  for (let i = 0; i < edges.length - 1; i += 1) {
    const [[a, b], [c, d]] = [edges[i], edges[i + 1]];
    part.plate("road", [a, b, d, c], Math.max(a[2], c[2]) + 0.3);
    for (const [from, to] of [[a, c], [b, d]]) {
      for (const [start, end] of besideGap(from, to, [0, 1]).map((piece) => piece.map((share) => mix(from, to, share)))) {
        part.beam("curb", [start[0], start[1], start[2] + 0.2], [end[0], end[1], end[2] + 0.2], 0.35, 0.7);
      }
      for (const [start, end] of besideGap(from, to, [0.02, 0.98]).map((piece) => piece.map((share) => mix(from, to, share)))) {
        part.beam("hedge", [start[0], start[1], start[2] + 0.75], [end[0], end[1], end[2] + 0.75], 0.7, 0.6);
      }
    }
  }
}

function plaza(part) {
  part.prism("road", [[-9, -13.5], [-1.5, -11.5], [7, -14], [7.6, -20], [5.6, -30], [1, -34], [-8.6, -33], [-9, -27]], [0, 0.06]);
  part.sector("white", [1.2, -24.8], [2.9, 3.4], [0, 359], [0.06, 0.09]);
  ["yellow", "red", "blue", "green"].forEach((color, i) => part.sector(color, [1.2, -24.8], [1, 2.5], [i * 90 + 12, i * 90 + 78], [0.06, 0.09]));
  part.box("stone", [-23, -8.8], [-26.8, -13.8], [0, 0.18]);
  part.box("stoneDark", [-9, -8.4], [-25.6, -15], [0, 0.12]);
  part.prism("tile", [[-33.4, -12.4], [-23.2, -12.6], [-21.5, -12.6], [-21.3, -5], [-16.6, -2], [-17.5, 2], [-27, 1.5], [-33.4, -4]], [0, 0.1]);
}

function lawns(part) {
  part.prism("field", [[9.5, -17], [22, -15], [60, -29], [62, -46], [56, -57], [14, -46], [7, -33]], [0, 0.05]);
  part.prism("court", [[62, -30], [76, -31], [73.5, -52], [69, -64], [57, -59], [62, -46]], [0, 0.08]);
  for (let row = 0; row < 4; row += 1) {
    for (let col = 0; col < 7; col += 1) part.box("concrete", [10 + col * 1.4, 11 + col * 1.4], [-24 - row * 1.4, -23 - row * 1.4], [0.05, 0.1]);
  }
}

function amphitheatre(part) {
  for (let tier = 0; tier < 8; tier += 1) part.sector("white", AMPHITHEATRE, [6 + tier, 7.05 + tier], [30, 97], [0, 0.4 * (tier + 1)]);
  part.sector("brick", AMPHITHEATRE, [14.05, 14.5], [30, 97], [0, 4.1]);
  part.sector("hedge", AMPHITHEATRE, [14.1, 15.2], [32, 95], [4, 4.6]);
}

const HILLTOP = [[-25, 14], [-16.5, 5.4], [-13.6, 2.6], [-8.4, -0.4], [3, 7], [8.5, 36], [-11, 37]];
const clamp01 = (t) => Math.min(1, Math.max(0, t));

/** Metres inside the hilltop. Negative outside. */
function insideHill([e, n]) {
  let nearest = Infinity;
  HILLTOP.forEach(([e0, n0], i) => {
    const [e1, n1] = HILLTOP[(i + 1) % HILLTOP.length];
    const share = clamp01(((e - e0) * (e1 - e0) + (n - n0) * (n1 - n0)) / ((e1 - e0) ** 2 + (n1 - n0) ** 2));
    nearest = Math.min(nearest, Math.hypot(e - e0 - share * (e1 - e0), n - n0 - share * (n1 - n0)));
  });
  return isInside(HILLTOP, [e, n]) ? nearest : -nearest;
}

function groundAt(place) {
  const t = clamp01((insideHill(place) + 1) / 4.5);
  return HILL * t * t * (3 - 2 * t) - 0.03;
}

/** A leaning column holds up one corner of a glass roof that rises away from the buildings. */
function canopy(part) {
  const [nw, sw, se, high] = [[-22.6, -14.4, 5.4], [-22.6, -26.2, 5.4], [-10.6, -26.4, 6.6], [-2.6, -15.4, 9.6]];
  for (const pane of [[nw, sw, high], [sw, se, high]]) part.plate("canopy", pane, 0.08);
  for (let i = 1; i < 10; i += 1) {
    const t = i / 10;
    part.beam("white", mix(nw, high, t), mix(sw, high, t), 0.12, 0.22);
    part.beam("white", mix(nw, sw, t), mix(nw, high, t), 0.12, 0.22);
    part.beam("white", mix(sw, high, t), mix(se, high, t), 0.12, 0.22);
    part.beam("white", mix(se, sw, t), mix(se, high, t), 0.12, 0.22);
  }
  for (const [from, to, width, height] of [[se, high, 0.6, 1.3], [nw, high, 0.5, 0.9], [sw, high, 0.5, 0.7], [nw, sw, 0.4, 0.5], [sw, se, 0.4, 0.5]]) part.beam("white", from, to, width, height);
  part.rod("white", [-1.4, -17.4, 0], [-2.8, -15.7, 9.3], 0.7, 0.5, 16);
  part.prism("curb", [[-6, -18.6], [1, -19.4], [-0.6, -14.6]], [0, 0.6]);
  part.prism("hedge", [[-5.2, -18.3], [0.4, -18.9], [-0.9, -15.2]], [0.6, 1.2]);
}

const LETTERS = {
  E: [[0, 0.4, 0, 2.2], [0, 1.5, 0, 0.4], [0, 1.3, 0.9, 1.3], [0, 1.5, 1.8, 2.2]],
  D: [[0, 0.4, 0, 2.2], [0, 1.2, 0, 0.4], [0, 1.2, 1.8, 2.2], [1.1, 1.5, 0.3, 1.9]],
  U: [[0, 0.4, 0.2, 2.2], [1.1, 1.5, 0.2, 2.2], [0.2, 1.3, 0, 0.4]],
};

/** Read from the plaza, so the first letter is the easternmost. */
function sign(part) {
  part.box("stoneDark", [-5.4, 3.2], [-45.6, -42], [0, 0.5]);
  part.box("black", [-4.6, 2.4], [-44.6, -44], [0.5, 2.2]);
  [..."EDU"].forEach((letter, i) => {
    for (const [u0, u1, v0, v1] of LETTERS[letter]) part.box("concrete", [1.7 - i * 2.1 - u1, 1.7 - i * 2.1 - u0], [-44.5, -44.1], [2.3 + v0, 2.3 + v1]);
  });
}

function smallBuildings(part) {
  // The kiosk at the top of the steps, its retaining wall, and the steps.
  part.box("concrete", [-14, -9.4], [3.2, 7.8], [0, HILL]);
  part.box("yellow", [-13, -10], [4.2, 7], [HILL, HILL + 2.4]);
  part.box("glassDark", [-13.1, -9.9], [4.6, 6.6], [HILL + 1, HILL + 2]);
  part.box("stoneDark", [-13.7, -9.3], [3.5, 7.7], [HILL + 2.4, HILL + 2.7]);
  part.stairs("stoneDark", [-20.4, -2.6, 0.1], [-15.4, 4.2, HILL], 2, 18);
  part.prism("stoneDark", [[-16.3, 4.7], [-14.5, 3.4], [-13.9, 1.7], [-12.8, 3.2], [-13.9, 3.3], [-13.9, 6], [-15.2, 6]], [0, HILL]); // from the steps to the roof terrace: photo 37
  // The covered passage beside the academic building, and the ivy wall.
  part.box("concrete", [-43, -33.6], [-11.4, -6.6], [2.8, 3.1]);
  part.glazing([-41, -7], [-41, -11], [0.2, 2.7]);
  part.box("leafDark", [-46, -33.4], [-4.4, -3.6], [0, 3]);
  part.prism("curb", [[-29, -8.4], [-25.6, -8.8], [-24.2, -6.2], [-26, -4.2], [-29, -4.6]], [0, 0.9]);
  // The gate.
  for (const e of [9.4, 17.6]) part.box("brick", [e - 0.4, e + 0.4], [33.6, 34.4], [HILL, HILL + 2.6]);
  for (let e = 10; e < 17.4; e += 0.4) part.box("steel", [e, e + 0.08], [33.95, 34.05], [HILL + 0.1, HILL + 2.2]);
}

const GROVES = [
  { corners: [[-96, -33.5], [-66, -37.5], [-66, -39.5], [-96, -35.5]], count: 12, size: [4, 6] },
  { corners: [[-96, 2], [-96, -34], [-94.5, -34], [-94.5, 2]], count: 12, size: [4, 6] },
  { corners: [[80, -30], [92, -24], [83, -66], [77, -60]], count: 16, size: [6, 9] },
  { corners: [[-10, -52], [58, -64], [58, -66], [-10, -54]], count: 22, size: [5, 8] },
  { corners: [[17, 34], [16, 10], [26, 0], [34, 4], [30, 30]], count: 16, size: [6, 9] },
  { corners: [[24, -8], [60, -20], [84, -30], [88, -22], [40, -6]], count: 20, size: [6, 10] },
  { corners: [[8, -36], [16, -48], [56, -60], [54, -54], [20, -42]], count: 18, size: [5, 8] },
  { corners: [[-8, -48], [8, -48], [6, -50.5], [-8, -50.5]], count: 6, size: [4, 6] },
  { corners: [[-22, 16], [-12, 9], [2, 14], [4, 33], [-8, 33]], count: 16, size: [5, 8] },
  { corners: [[-93, -1], [-50, -2], [-50, -0.6], [-93, -0.2]], count: 11, size: [4, 6] },
];

const CROWN = 3; // metres a crown spreads from its trunk

/** No tree grows through the walls of Novus or on the way into it. */
function isBesideNovus([e, n]) {
  return [[0, 0], [CROWN, 0], [-CROWN, 0], [0, CROWN], [0, -CROWN]].some(([de, dn]) => [NOVUS, COMPLEX].some((outline) => isInside(outline, [e + de, n + dn])));
}

function trees(part, random) {
  for (const { corners, count, size } of GROVES) {
    for (let i = 0; i < count; i += 1) {
      const shares = corners.map(() => random() ** 2);
      const total = shares.reduce((sum, share) => sum + share, 0);
      const at = corners.reduce(([e, n], corner, k) => [e + (corner[0] * shares[k]) / total, n + (corner[1] * shares[k]) / total], [0, 0]);
      const height = size[0] + random() * (size[1] - size[0]); // drawn even when the tree is skipped, so the others stay put
      if (!isBesideNovus(at)) part.tree([...at, groundAt(at)], height);
    }
  }
  part.tree([-27, -6.4, 0.9], 4); // the frangipani in its planter
  for (const at of [[9.5, -16, 0], [8.6, -21, 0], [-6, 12, HILL]]) part.tree(at, 5);
}

/** SITE_TALL is hidden while one building is open, so nothing stands in front of its rooms. */
export function campusSite() {
  const ground = new Part("SITE_GROUND", ORIGIN);
  ground.prism("lawn", CAMPUS, [-0.3, -0.04]);
  ground.terrain("lawn", groundAt, (place) => isInside(CAMPUS, place) && groundAt(place) > -0.03, [-40, 24], [-10, 44], 1);
  streets(ground, CAMPUS, APPROACH);
  for (const build of [road, plaza, lawns, amphitheatre]) build(ground);
  const tall = new Part("SITE_TALL", ORIGIN);
  for (const build of [canopy, sign, smallBuildings]) build(tall);
  trees(tall, seeded(42));
  novusGate(ground, tall, roadHeight(ROAD_GAP.at[1]), seeded(164));
  novusCourt(ground, tall);
  return [ground, tall];
}
