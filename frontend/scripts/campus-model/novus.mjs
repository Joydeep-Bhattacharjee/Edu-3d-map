/**
 * Novus: the weathered white concrete tower just inside the gate (the owner's pics 6 and 165), on OpenStreetMap's
 * outline of it. Eight floors and an open roof frame, as the owner confirmed on 2026-12-14. Inside: novusInside.mjs.
 */
import { DetailedPart as Part } from "./details.mjs";
import { FLOOR, length2d, mix, seeded } from "./kit.mjs";
import { BASE } from "./novusFrame.mjs";
import { inside, stairwell } from "./novusInside.mjs";

export { BASE };

export const ORIGIN = { e: 32.5, n: 32.5 };
/** South-west, south-east, north-east, north-west: anticlockwise, so the outside of each side is on its right. */
export const OUTLINE = [[19.8, 27.4], [35.6, 24.1], [45.1, 36.3], [22.7, 41.0]];
export const FLOORS = 8;
/** Where the corridor from the NOVUS door comes in, as shares of the south side. */
const DOORWAY = [0.38, 0.58];

const BAY = 4.6; // one window box per bay, as in pic 6
const WINDOW = 2.2;
const SILL = 0.9;
const HEAD = 2.7;
const BOX = 0.6; // how far a window box stands out of the wall
const FRAME = 3.4; // the open concrete frame on the roof
/** Floors where some window boxes have louvres (pic 6). The top two have only glass. */
const LOUVRED = new Set([1, 2, 3, 4, 5]);
/** Floors whose finish a photo shows: grey wood-look tiles (pics 52-62), the library's laminate (147, 162). */
const FLOOR_LOOK = { 0: "wood", 1: "tile", 2: "tile", 3: "planks", 4: "planks", 5: "planks", 7: "wood" }; // the lobby's wood (pics 16-18), the marble of the 2nd and 3rd floors (25-36)

const sides = () => OUTLINE.map((a, i) => [a, OUTLINE[(i + 1) % OUTLINE.length]]);
const shift = ([e, n], [de, dn], by) => [e + de * by, n + dn * by];

function outward(a, b) {
  const length = length2d(a, b);
  return [(b[1] - a[1]) / length, -(b[0] - a[0]) / length];
}

/** Where the windows of one side start and end, as shares of its length. */
function windowsOf(a, b) {
  const length = length2d(a, b);
  const count = Math.max(1, Math.floor(length / BAY));
  const half = WINDOW / 2 / length;
  return Array.from({ length: count }, (_, i) => [(i + 0.5) / count - half, (i + 0.5) / count + half]);
}

/** A window box: glass in the wall, a ledge, a hood and two fins, and louvres in front of some (one panel, painted by surfaces.ts). */
function windowBox(part, [w0, w1], base, out, isLouvred) {
  const [h0, h1] = [base + SILL, base + HEAD];
  part.wall("glassDark", w0, w1, [h0, h1], 0.08);
  const [l0, l1] = [shift(w0, out, BOX / 2), shift(w1, out, BOX / 2)];
  part.wall("concrete", l0, l1, [h0 - 0.15, h0], BOX + 0.1);
  part.wall("concrete", l0, l1, [h1, h1 + 0.15], BOX + 0.1);
  for (const corner of [w0, w1]) part.wall("weathered", corner, shift(corner, out, BOX), [h0, h1], 0.12);
  if (!isLouvred) return;
  part.wall("louvre", shift(w0, out, BOX - 0.08), shift(w1, out, BOX - 0.08), [h0 + 0.1, h1 - 0.05], 0.06);
}

/** The wall between two windows, sometimes streaked by the rain. */
function pier(part, p0, p1, base, random) {
  part.wall("weathered", p0, p1, [base + SILL, base + HEAD], 0.3);
  const width = length2d(p0, p1);
  if (width < 0.5 || random() > 0.6) return;
  const t = random() * (1 - 0.3 / width);
  const out = outward(p0, p1);
  const [a, b] = [shift(mix(p0, p1, t), out, 0.03), shift(mix(p0, p1, t + 0.3 / width), out, 0.03)];
  part.wall("stain", a, b, [base + FLOOR * (1 - random()), base + FLOOR], 0.3);
}

/** One side of one storey: bands above and below the windows, piers between them, and the windows. */
function side(part, a, b, level, random) {
  const base = BASE + level * FLOOR;
  const out = outward(a, b);
  part.wall("weathered", a, b, [base, base + SILL], 0.3);
  part.wall("weathered", a, b, [base + HEAD, base + FLOOR], 0.3);
  part.wall("concrete", shift(a, out, 0.05), shift(b, out, 0.05), [base - 0.1, base + 0.2], 0.3);
  const windows = windowsOf(a, b);
  const edges = [0, ...windows.flat(), 1];
  for (let i = 0; i < edges.length; i += 2) pier(part, mix(a, b, edges[i]), mix(a, b, edges[i + 1]), base, random);
  for (const [t0, t1] of windows) {
    windowBox(part, [mix(a, b, t0), mix(a, b, t1)], base, out, LOUVRED.has(level) && random() < 0.5);
  }
}

/** The ground floor's south side: glass, and an opening where the corridor from the NOVUS door comes in. */
function entrance(part, a, b) {
  const out = outward(a, b);
  const [d0, d1] = DOORWAY.map((t) => mix(a, b, t));
  const [floor, head] = [BASE + 0.2, BASE + HEAD];
  part.wall("weathered", a, b, [head, BASE + FLOOR], 0.3);
  part.wall("concrete", shift(a, out, 0.05), shift(b, out, 0.05), [head, head + 0.2], 0.4);
  part.glazing(a, d0, [floor, head], { bay: 1.4 });
  part.glazing(d1, b, [floor, head], { bay: 1.4 });
}

function storey(level, random) {
  const part = new Part(`NOV_F${level}`, ORIGIN);
  const base = BASE + level * FLOOR;
  if (level === 0) part.prism("weathered", OUTLINE, [0, BASE]); // the plinth it stands on
  part.prism(FLOOR_LOOK[level] ?? "cream", OUTLINE, [base, base + 0.2], level > 0 ? [stairwell()] : []);
  // A white ceiling under the floor above, as in every inside photo, open where the stairs go up.
  part.prism("white", OUTLINE, [base + FLOOR - 0.02, base + FLOOR], level < FLOORS - 1 ? [stairwell()] : []);
  inside(part, level, FLOORS);
  sides().forEach(([a, b], i) => {
    if (level === 0 && i === 0) entrance(part, a, b);
    else side(part, a, b, level, random);
  });
  return part;
}

/** The roof: a parapet, and the open concrete frame that stands above it in pic 6. */
function roof() {
  const part = new Part(`NOV_F${FLOORS}`, ORIGIN);
  const base = BASE + FLOORS * FLOOR;
  const top = base + FRAME;
  part.prism("concrete", OUTLINE, [base, base + 0.2]);
  for (const [a, b] of sides()) {
    part.wall("weathered", a, b, [base, base + 1.1], 0.3);
    part.wall("weathered", a, b, [top - 0.5, top], 0.45);
    const count = Math.ceil(length2d(a, b) / 8);
    for (let i = 0; i < count; i += 1) {
      const [e, n] = mix(a, b, i / count);
      part.box("weathered", [e - 0.25, e + 0.25], [n - 0.25, n + 0.25], [base, top]);
    }
  }
  const [sw, se, ne, nw] = OUTLINE;
  part.wall("weathered", mix(nw, sw, 0.5), mix(se, ne, 0.5), [top - 0.5, top], 0.45);
  return part;
}

export function novusBuilding() {
  const random = seeded(625);
  return [...Array.from({ length: FLOORS }, (_, level) => storey(level, random)), roof()];
}
