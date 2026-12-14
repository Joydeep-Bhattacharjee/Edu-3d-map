/**
 * The red-brick building where students punch their ID card, and the gallery beside it (owner's pics 164, 8-12, 7).
 * Steps up from the road at its north end under a rust-red steel canopy; from the porch the way turns right, through
 * a row of turnstiles, past the guards' desk, along windows onto the gallery and out to the courtyard
 * (owner's marks, 2026-12-14). Nothing of the building lies left of the porch.
 */
import { WAY, at as onSite, marigolds } from "./novusFrame.mjs";

const LENGTH = 11.77; // along the road
const DEPTH = 10.83;
/** Measured from the north end southwards, so "further in" is a larger u. */
const at = (u, v) => onSite(LENGTH - u, v);
const at3 = (u, v, h) => [...at(u, v), h];
const quad = ([u0, u1], [v0, v1]) => [at(u0, v0), at(u0, v1), at(u1, v1), at(u1, v0)];
const ubox = (part, name, u, v, h) => part.prism(name, quad(u, v), h);

const TOP = WAY + 3.2;
const PORCH = { u: [0.55, 4.6], v: [0, 5] }; // open to the road, at the top of the steps
const STEPS = { u: 2.4, width: 3.6, run: 1.8, count: 8 };
const GATE = 5.2; // the turnstiles stand in a row across the way, from here to a metre further in
const LANE = 1.6;
const OFFICE = { u: [7.4, 9], v: [5, 7.6] }; // the guards' desk behind a low glass screen
const DOORWAY = [8.4, 9.6]; // from the hall onto the gallery: the white step in pic 7
const EXIT = [9.8, 11.3]; // straight on, out to the courtyard
const GALLERY = [LENGTH, 14.6];

/** Where the steps meet the road, so site.mjs leaves a gap in the curb and the hedge there. */
export const ROAD_GAP = { at: at(STEPS.u, -STEPS.run), half: STEPS.width / 2 + 0.3 };

function shell(part) {
  ubox(part, "concrete", [0, LENGTH], [0, DEPTH], [0, WAY - 0.05]);
  ubox(part, "stone", [0, GATE], [0, PORCH.v[1]], [WAY - 0.05, WAY]);
  ubox(part, "white", [GATE, LENGTH], [0, DEPTH], [WAY - 0.05, WAY]);
  ubox(part, "stone", [0, GATE], [PORCH.v[1], DEPTH], [WAY - 0.05, WAY]);
  // The road side: a pillar at the corner, the open porch, then brick with a big window and a wooden panel.
  part.wall("brick", at(0, 0), at(PORCH.u[0], 0), [WAY, TOP], 0.6);
  part.wall("brick", at(PORCH.u[1], 0), at(6.4, 0), [WAY, TOP]);
  part.wall("brick", at(6.4, 0), at(9.4, 0), [WAY, WAY + 0.9]);
  part.glazing(at(6.4, 0), at(9.4, 0), [WAY + 0.9, WAY + 2.4], { bay: 1.5 });
  part.wall("brick", at(6.4, 0), at(9.4, 0), [WAY + 2.4, TOP]);
  part.wall("brick", at(9.4, 0), at(LENGTH, 0), [WAY, TOP]);
  part.wall("wood", at(9.8, -0.17), at(11.4, -0.17), [WAY + 0.3, WAY + 2.6], 0.05);
  part.wall("brick", at(0, 0), at(0, DEPTH), [WAY, TOP]);
  part.wall("brick", at(0, DEPTH), at(EXIT[0], DEPTH), [WAY, TOP]);
  part.wall("brick", at(EXIT[0], DEPTH), at(EXIT[1], DEPTH), [WAY + 2.4, TOP]);
  part.wall("brick", at(EXIT[1], DEPTH), at(LENGTH, DEPTH), [WAY, TOP]);
  part.glazing(at(6, DEPTH + 0.1), at(7.6, DEPTH + 0.1), [WAY + 1, WAY + 2.3], { glass: "glassDark" });
  ubox(part, "white", [0, LENGTH], [0.3, DEPTH], [WAY + 2.85, WAY + 2.9]); // the ceiling tiles of pics 9-11
  ubox(part, "tin", [-0.2, LENGTH + 0.2], [-0.2, DEPTH + 0.2], [TOP, TOP + 0.12]);
}

/** The south wall: windows onto the gallery between brick piers, and a door near the far end. */
function galleryWall(part) {
  const u = LENGTH;
  part.wall("brick", at(u, 0), at(u, DOORWAY[0]), [WAY, WAY + 0.9]);
  part.glazing(at(u, 0.4), at(u, DOORWAY[0] - 0.3), [WAY + 0.9, WAY + 2.6], { bay: 1.7 });
  for (let v = 0.4; v < DOORWAY[0]; v += 1.7) part.wall("brick", at(u, v), at(u, v + 0.35), [WAY, TOP], 0.3);
  part.wall("brick", at(u, DOORWAY[0] - 0.3), at(u, DOORWAY[0]), [WAY, TOP]);
  part.wall("brick", at(u, 0), at(u, DOORWAY[0]), [WAY + 2.6, TOP]);
  part.wall("brick", at(u, DOORWAY[0]), at(u, DOORWAY[1]), [WAY + 2.3, TOP]);
  part.wall("brick", at(u, DOORWAY[1]), at(u, DEPTH), [WAY, TOP]);
  ubox(part, "white", [u, u + 0.5], [DOORWAY[0] - 0.1, DOORWAY[1] + 0.1], [WAY, WAY + 0.12]);
}

/** The porch's back wall, the closed room behind it, the yellow-and-black edge, the turnstiles and the guards' desk. */
function hall(part) {
  part.wall("brick", at(0, PORCH.v[1]), at(GATE, PORCH.v[1]), [WAY, TOP]);
  part.wall("brick", at(GATE, PORCH.v[1]), at(GATE, DEPTH), [WAY, TOP]);
  for (let v = 0.3, i = 0; v < PORCH.v[1] - 0.3; v += 0.3, i += 1) {
    part.wall(i % 2 ? "black" : "yellow", at(GATE - 0.15, v), at(GATE - 0.15, v + 0.3), [WAY, WAY + 0.015], 0.2);
  }
  for (let v = 0.25; v < PORCH.v[1]; v += LANE) {
    part.wall("stainless", at(GATE, v), at(GATE + 1, v), [WAY, WAY + 1], 0.28);
    part.wall("stainless", at(GATE - 0.05, v), at(GATE + 1.05, v), [WAY + 1, WAY + 1.05], 0.34);
    part.wall("green", at(GATE - 0.02, v), at(GATE + 0.1, v), [WAY + 0.72, WAY + 0.86], 0.3);
  }
  const { u, v } = OFFICE;
  part.glazing(at(u[0], v[0]), at(u[1], v[0]), [WAY, WAY + 1.2], { bay: 0.8 });
  part.glazing(at(u[0], v[0]), at(u[0], v[1]), [WAY, WAY + 1.2], { bay: 0.9 });
  ubox(part, "wood", [u[0] + 0.2, u[1]], [6.4, 7.2], [WAY, WAY + 0.75]);
  ubox(part, "screen", [8, 8.5], [6.75, 6.8], [WAY + 0.75, WAY + 1.15]);
}

/** Up from the road, under the steel canopy: hedge and rail on the right going up, a planter on the left (pic 164). */
function steps(ground, tall, road) {
  const { u, width, run, count } = STEPS;
  ground.stairs("concrete", at3(u, -run, road), at3(u, 0, WAY), width, count);
  const [left, right] = [u - width / 2 - 0.2, u + width / 2 + 0.2];
  ground.wall("curb", at(right, -run), at(right, 0), [road, WAY + 0.3], 0.4);
  tall.wall("hedge", at(right, -run + 0.1), at(right, 0), [WAY + 0.3, WAY + 0.9], 0.5);
  tall.beam("rust", at3(right - 0.25, -run, WAY + 0.4), at3(right - 0.25, 0, WAY + 1.1), 0.06, 0.06);
  ground.wall("brick", at(left, -run), at(left, 0), [road, WAY + 0.5], 0.4);
  const [low, high] = [TOP - 0.3, TOP + 0.15];
  const [u0, u1] = [PORCH.u[0] - 0.6, PORCH.u[1] + 0.2];
  tall.plate("tin", [at3(u0, -run - 0.3, low), at3(u1, -run - 0.3, low), at3(u1, 0, high), at3(u0, 0, high)], 0.08);
  for (const post of [u0 + 0.2, u1 - 0.2]) {
    for (const side of [-0.15, 0.15]) tall.rod("rust", at3(post + side, -run - 0.2, road), at3(post + side, -run - 0.2, low), 0.06, 0.06, 6);
    for (let h = road + 0.5; h < low; h += 0.6) tall.beam("rust", at3(post - 0.15, -run - 0.2, h), at3(post + 0.15, -run - 0.2, h), 0.05, 0.05);
    tall.beam("rust", at3(post, -run - 0.2, low - 0.6), at3(post, 0, TOP - 0.2), 0.08, 0.08);
  }
  tall.beam("rust", at3(u0, -run - 0.2, low - 0.05), at3(u1, -run - 0.2, low - 0.05), 0.1, 0.14);
}

/** The covered gallery: a tin roof on steel posts, a blue tin fence, then a cream wall lined with marigolds (pic 7). */
function gallery(ground, tall) {
  const [inner, outer] = GALLERY;
  ubox(ground, "concrete", [inner, outer], [0.3, DEPTH], [0, WAY]);
  ground.wall("brick", at(inner, 0.3), at(outer, 0.3), [0, WAY + 3]);
  ground.wall("brick", at(outer, 0.3), at(outer, 4.5), [0, WAY + 1]);
  tall.wall("tinBlue", at(outer, 0.3), at(outer, 4.5), [WAY + 1, WAY + 3.6], 0.08);
  ground.wall("concrete", at(outer, 4.5), at(outer, DEPTH), [0, WAY + 4.2]);
  marigolds(ground, at(outer - 0.35, 4.8), at(outer - 0.35, DEPTH - 0.2), WAY);
  tall.plate("tin", [at3(inner - 0.1, 0.3, WAY + 3), at3(inner - 0.1, DEPTH + 0.2, WAY + 3), at3(outer + 0.1, DEPTH + 0.2, WAY + 2.8), at3(outer + 0.1, 0.3, WAY + 2.8)], 0.06);
  for (const v of [0.6, 4.2, 7.8, DEPTH]) tall.rod("rust", at3(outer - 0.25, v, WAY), at3(outer - 0.25, v, WAY + 2.8), 0.07, 0.07, 6);
  tall.beam("rust", at3(outer - 0.25, 0.3, WAY + 2.75), at3(outer - 0.25, DEPTH + 0.2, WAY + 2.75), 0.1, 0.12);
}

/** Creepers over the road side, as in photo 15. */
function creepers(tall, random) {
  tall.prism("hedge", quad([PORCH.u[1] + 0.3, LENGTH], [0, 0.9]), [TOP + 0.12, TOP + 0.7]);
  tall.vines(at(PORCH.u[1] + 0.3, -0.15), at(LENGTH, -0.15), TOP + 0.3, random, 1.4);
}

/** @param road the height of the road at the foot of the steps */
export function novusGate(ground, tall, road, random) {
  shell(tall);
  galleryWall(tall);
  hall(tall);
  steps(ground, tall, road);
  gallery(ground, tall);
  creepers(tall, random);
}
