/** The neighbourhood as a plain street map, so the campus stands out. Data: © OpenStreetMap contributors. */
import { readFileSync } from "node:fs";

const { roads, buildings, water } = JSON.parse(readFileSync(new URL("./streets.json", import.meta.url), "utf8"));

const BLOCK_HEIGHT = 3; // all alike: these are not models of real buildings
const REACH = 340;
const STEP = 6;

export function isInside(corners, [e, n]) {
  let inside = false;
  corners.forEach(([e0, n0], i) => {
    const [e1, n1] = corners[(i + 1) % corners.length];
    if (n0 > n !== n1 > n && e < ((e1 - e0) * (n - n0)) / (n1 - n0) + e0) inside = !inside;
  });
  return inside;
}

/** The parts of a street outside `area`, as straight pieces. */
function outside(points, area) {
  const pieces = [];
  for (let i = 0; i < points.length - 1; i += 1) {
    const [a, b] = [points[i], points[i + 1]];
    const at = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const count = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / STEP));
    let start = null;
    for (let k = 0; k <= count; k += 1) {
      const isOut = k < count && !isInside(area, at((k + 0.5) / count));
      if (isOut && start === null) start = k;
      if (!isOut && start !== null) {
        pieces.push([at(start / count), at(k / count)]);
        start = null;
      }
    }
  }
  return pieces;
}

export function streets(part, campus, roadArea) {
  part.box("land", [-900, 900], [-900, 900], [-1.2, -0.3]);
  for (const { width, points } of roads) {
    for (const [a, b] of outside(points, campus)) {
      const middle = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      if (isInside(roadArea, middle) || Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.5) continue;
      part.wall("street", a, b, [-0.3, -0.18], width);
      part.disc("street", b, width / 2, [-0.3, -0.185]);
    }
  }
  for (const corners of buildings) {
    if (corners.some((corner) => isInside(campus, corner)) || Math.hypot(...corners[0]) > REACH) continue;
    part.prism("block", corners, [-0.3, BLOCK_HEIGHT]);
  }
  for (const corners of water) part.prism("water", corners, [-0.3, -0.2]);
}
