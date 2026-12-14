/**
 * Where the way into Novus lies (owner's pics 164, 2-12): measured along the walls of the red-brick ID building,
 * OpenStreetMap's outline right of the ramp (the owner's "A" in photo 15). u runs north along its road side,
 * v east from it. The tower's south face is at u ≈ 36.
 * The order of the places is from the photos; their sizes and the heights are estimates.
 */
/**
 * How high Novus's ground floor ("1st floor") stands: one storey above the courtyard, whose steps rise from the
 * road (owner's pics 164, 2 and 6). An estimate. backend/data/edu_main.json gives the same as the footprint's base.
 */
export const BASE = 5;

const SW = [10.4, -7.5];
const ALONG = [0.2124, 0.9771]; // u: north along the road
const ACROSS = [0.9771, -0.2124]; // v: east, away from the road

/** A place [east, north] from [u, v]. */
export const at = (u, v) => [SW[0] + ALONG[0] * u + ACROSS[0] * v, SW[1] + ALONG[1] * u + ACROSS[1] * v];
export const at3 = (u, v, h) => [...at(u, v), h];
export const quad = ([u0, u1], [v0, v1]) => [at(u0, v0), at(u0, v1), at(u1, v1), at(u1, v0)];
/** Angles for Part.sector, which counts anticlockwise from east, from angles counted from v towards u. */
export const turn = (degrees) => degrees + (Math.atan2(ACROSS[1], ACROSS[0]) * 180) / Math.PI;

/** The ID building, the gallery and the courtyard: one storey up a flight of steps from the road. */
export const WAY = 2;
/** The NOVUS door and the tower's ground floor ("1st floor"): a storey above the courtyard. */
export const DOOR = BASE + 0.2;

/** Everything of the way in, for keeping trees out and the walk in. */
export const COMPLEX = [
  [-3.3, -2.4], [12, -2.4], [12, 0.2], [14.8, 0.2], [21, 6], [36.5, 6], [36.5, 26.5], [27.5, 31.5], [8, 32], [1.5, 29], [-3.3, 22.5],
].map(([u, v]) => at(u, v));

/** Marigolds in terracotta pots along a wall: pics 4, 5 and 7. */
export function marigolds(part, a, b, base, step = 1.2) {
  const count = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
  for (let i = 0; i <= count; i += 1) {
    const [e, n] = [a[0] + ((b[0] - a[0]) * i) / count, a[1] + ((b[1] - a[1]) * i) / count];
    part.rod("terracotta", [e, n, base], [e, n, base + 0.32], 0.15, 0.2, 6);
    part.rod("leaf", [e, n, base + 0.32], [e, n, base + 0.52], 0.2, 0.14, 4);
    part.rod(i % 3 === 0 ? "marigoldYellow" : "marigold", [e, n, base + 0.52], [e, n, base + 0.64], 0.12, 0.07, 4);
  }
}

/** Block letters, 1.5 wide and 2.2 high before scaling: [from, to] across and up. */
const LETTERS = {
  N: [[0, 0.4, 0, 2.2], [1.1, 1.5, 0, 2.2], [0.35, 0.75, 1.3, 1.9], [0.55, 0.95, 0.7, 1.5], [0.75, 1.15, 0.3, 0.9]],
  O: [[0, 0.4, 0, 2.2], [1.1, 1.5, 0, 2.2], [0, 1.5, 0, 0.4], [0, 1.5, 1.8, 2.2]],
  V: [[0, 0.4, 0.9, 2.2], [1.1, 1.5, 0.9, 2.2], [0.25, 0.7, 0.35, 1.1], [0.8, 1.25, 0.35, 1.1], [0.5, 1, 0, 0.5]],
  U: [[0, 0.4, 0.2, 2.2], [1.1, 1.5, 0.2, 2.2], [0.2, 1.3, 0, 0.4]],
  S: [[0, 1.5, 1.8, 2.2], [0, 0.4, 1.1, 2], [0, 1.5, 0.9, 1.3], [1.1, 1.5, 0.2, 1.1], [0, 1.5, 0, 0.4]],
};

/** A word on a wall at v, read by someone facing it from the v side, so it runs along u. */
export function word(part, text, material, [u, v], base, scale) {
  [...text].forEach((letter, i) => {
    const start = u + i * 1.9 * scale;
    for (const [x0, x1, y0, y1] of LETTERS[letter]) {
      part.wall(material, at(start + x0 * scale, v), at(start + x1 * scale, v), [base + y0 * scale, base + y1 * scale], 0.06);
    }
  });
}
