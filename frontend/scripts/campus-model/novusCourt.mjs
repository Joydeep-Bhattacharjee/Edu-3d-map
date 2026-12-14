/**
 * From the gallery to the NOVUS door (owner's pics 4, 5, 6, 2, 3 and 13): a paved courtyard with a tree and
 * marigolds, rainbow tiers climbing on its right, steps up under a steel pergola, the wood-clad NOVUS door, and
 * the low glass hall in front of the tower. Through the door a lit corridor leads into the tower's ground floor.
 */
import { DOOR, WAY, at, at3, marigolds, quad, turn, word } from "./novusFrame.mjs";

const COURT = [[-3, 10.83], [21, 10.83], [21, 12], [23, 12], [23, 16.4], [27, 16.4], [27, 28], [20, 31.6], [8, 31.6], [2, 28.6], [-3, 22]]; // from the gallery's end, south of the ID building
const ID_NORTH = 11.77; // the ID building's north side: the courtyard's wall runs on from it
const TIERS = { centre: [14, 14], from: -40, to: 35, first: 5, depth: 1.5, colours: ["lavender", "skyBlue", "green", "yellow", "orange", "red"] };
const AISLE = { angle: -2, half: 7 }; // the white steps up through the tiers (pic 5)
const TERRACE = 3; // the top of the tiers, behind the colourful railings
const STAIRS = { from: 23, to: 28.6, v: [12, 16.4], count: 18 };
const LANDING = [STAIRS.to, 32];
const BLOCK = { u: [21, 36], v: [6, 12] }; // the wood-clad front of Novus
const DOORWAY = [29.6, 31.4];
const LOBBY = { u: [29, 36.2], v: [7.4, 11.85] };
const HALL = { u: [27, 36], v: [16.4, 26] }; // the glass hall
const STOREY = 3.4;
const OUTWARD = [0.9771, -0.2124]; // v, as [east, north]: the way the NOVUS doors swing

const ubox = (part, name, u, v, h) => part.prism(name, quad(u, v), h);
const polar = (r, degrees) => {
  const angle = (degrees * Math.PI) / 180;
  return at(TIERS.centre[0] + r * Math.sin(angle), TIERS.centre[1] + r * Math.cos(angle));
};

function courtyard(ground, tall) {
  ground.prism("concrete", COURT.map(([u, v]) => at(u, v)), [0, WAY]);
  tall.wall("concrete", at(ID_NORTH, 10.83), at(21, 10.83), [0, WAY + 4.2]);
  marigolds(ground, at(12.1, 11.15), at(20.8, 11.15), WAY);
  ubox(tall, "white", [19.6, 20.9], [11.1, 12.4], [WAY, WAY + 2.2]); // the frame under a white sheet (pic 4)
  // The tree in the middle, with stools round it (pic 5).
  const tree = [8.5, 15.5];
  tall.tree([...at(...tree), WAY], 7);
  for (let i = 0; i < 8; i += 1) {
    const angle = (i * Math.PI) / 4;
    ground.disc("concrete", at(tree[0] + 1.4 * Math.sin(angle), tree[1] + 1.4 * Math.cos(angle)), 0.22, [WAY, WAY + 0.45]);
  }
}

/** Six coloured tiers with grass between them, from lavender at the bottom to red at the top (pics 5 and 6). */
function tiers(ground, tall) {
  const { first, depth, colours, from, to } = TIERS;
  const rise = (DOOR - WAY) / colours.length;
  const sides = [[from, AISLE.angle - AISLE.half], [AISLE.angle + AISLE.half, to]].map(([a, b]) => [turn(a), turn(b)].sort((x, y) => x - y));
  const centre = at(...TIERS.centre);
  colours.forEach((colour, i) => {
    const [r, top] = [first + i * depth, WAY + (i + 1) * rise];
    for (const side of sides) {
      ground.sector(colour, centre, [r, r + 0.45], side, [WAY, top]);
      ground.sector("lawn", centre, [r + 0.45, r + depth], side, [WAY, top - 0.04]);
    }
  });
  const last = first + colours.length * depth;
  const whole = [turn(from), turn(to)].sort((x, y) => x - y);
  ground.sector("lawn", centre, [first - 1.4, first], whole, [WAY, WAY + 0.03]);
  ground.sector("concrete", centre, [last, last + TERRACE], whole, [0, DOOR]);
  ground.stairs("white", [...polar(first - 0.3, AISLE.angle), WAY], [...polar(last, AISLE.angle), DOOR], 1.3, 18);
  const rails = ["pink", "yellow", "green", "skyBlue", "red"];
  const count = Math.round(((to - from) * Math.PI * (last + TERRACE)) / 180 / 1.4);
  for (let i = 0; i <= count; i += 1) {
    const [here, next] = [from + ((to - from) * i) / count, from + ((to - from) * (i + 1)) / count];
    const post = polar(last + TERRACE - 0.2, here);
    tall.rod(rails[i % rails.length], [...post, DOOR], [...post, DOOR + 1.1], 0.04, 0.04, 6);
    if (i < count) tall.beam(rails[i % rails.length], [...post, DOOR + 1.1], [...polar(last + TERRACE - 0.2, next), DOOR + 1.1], 0.05, 0.05);
  }
}

/** Steps up between grey walls under a steel pergola, to the landing at the NOVUS door (pics 2 and 3). */
function pergolaStairs(ground, tall) {
  const { from, to, v, count } = STAIRS;
  const middle = (v[0] + v[1]) / 2;
  ground.stairs("concrete", at3(from, middle, WAY), at3(to, middle, DOOR), v[1] - v[0], count);
  ground.wall("slate", at(from, v[1] + 0.15), at(to, v[1] + 0.15), [WAY, DOOR + 1], 0.3);
  ubox(ground, "concrete", LANDING, v, [WAY, DOOR]);
  ubox(ground, "black", DOORWAY, [v[0] + 0.15, v[0] + 1.3], [DOOR, DOOR + 0.02]); // the mat
  ubox(tall, "slate", [LANDING[1], 36], v, [WAY, DOOR + STOREY]);
  tall.wall("stoneDark", at(LANDING[1] - 0.04, 13.2), at(LANDING[1] - 0.04, 14.4), [DOOR, DOOR + 2.2], 0.06); // a grey door
  const high = DOOR + 3.3;
  for (let u = from - 0.6; u <= LANDING[1] + 0.01; u += 1.6) tall.beam("steel", at3(u, v[0], high), at3(u, v[1] + 0.3, high), 0.12, 0.28);
  for (let w = v[0]; w <= v[1] + 0.31; w += 1.1) tall.beam("steel", at3(from - 0.6, w, high + 0.2), at3(LANDING[1], w, high + 0.2), 0.1, 0.14);
  for (const u of [from - 0.6, (from + to) / 2]) tall.rod("steel", at3(u, v[1] + 0.3, WAY), at3(u, v[1] + 0.3, high), 0.1, 0.1, 6);
}

/** The grey base and the wood-clad storey with the NOVUS door; inside, the corridor with the sign (pics 3 and 13). */
function novusFront(ground, tall) {
  const { u, v } = BLOCK;
  const top = DOOR + STOREY;
  ubox(ground, "slate", u, v, [0, DOOR]);
  tall.wall("black", at(u[0] + 0.2, v[1] + 0.04), at(u[0] + 1.8, v[1] + 0.04), [WAY + 0.3, DOOR - 0.4], 0.05); // the grille (pic 6)
  for (let h = WAY + 0.5; h < DOOR - 0.4; h += 0.35) tall.wall("steel", at(u[0] + 0.2, v[1] + 0.07), at(u[0] + 1.8, v[1] + 0.07), [h, h + 0.05], 0.04);
  tall.wall("wood", at(u[0], v[1]), at(DOORWAY[0] - 0.3, v[1]), [DOOR, top]);
  tall.wall("wood", at(DOORWAY[1] + 0.3, v[1]), at(LANDING[1], v[1]), [DOOR, top]);
  tall.wall("wood", at(DOORWAY[0] - 0.3, v[1]), at(DOORWAY[1] + 0.3, v[1]), [DOOR + 2.9, top]);
  for (const [a, b] of [[DOORWAY[0] - 0.3, DOORWAY[0]], [DOORWAY[1], DOORWAY[1] + 0.3]]) tall.wall("slate", at(a, v[1] + 0.1), at(b, v[1] + 0.1), [DOOR, DOOR + 2.9], 0.5);
  tall.wall("slate", at(DOORWAY[0] - 0.3, v[1] + 0.1), at(DOORWAY[1] + 0.3, v[1] + 0.1), [DOOR + 2.5, DOOR + 2.9], 0.5);
  tall.openDoors(at(DOORWAY[0], v[1]), at(DOORWAY[1], v[1]), [DOOR, DOOR + 2.5], OUTWARD);
  tall.wall("wood", at(u[0], v[0]), at(u[0], v[1]), [DOOR, top]);
  tall.wall("weathered", at(u[0], v[0]), at(u[1], v[0]), [DOOR, top]);
  ubox(tall, "slate", u, v, [top, top + 0.2]);
  // The corridor: warm wood floor, wood-slat ceiling, NOVUS in yellow with a red arrow.
  const { u: lu, v: lv } = LOBBY;
  ubox(tall, "wood", lu, lv, [DOOR, DOOR + 0.02]);
  tall.wall("wood", at(lu[0], lv[0]), at(u[1], lv[0]), [DOOR, top], 0.2);
  tall.wall("slate", at(lu[0], lv[0]), at(lu[0], v[1]), [DOOR, top], 0.2);
  for (let w = lu[0] + 0.2; w < u[1]; w += 0.5) tall.wall("wood", at(w, lv[0]), at(w, lv[1]), [DOOR + 2.75, DOOR + 2.85], 0.08);
  word(tall, "NOVUS", "neon", [30.4, lv[0] + 0.14], DOOR + 1.1, 0.22);
  tall.beam("red", at3(32.6, lv[0] + 0.14, DOOR + 1.6), at3(32.9, lv[0] + 0.14, DOOR + 1.35), 0.06, 0.08);
  tall.beam("red", at3(32.6, lv[0] + 0.14, DOOR + 1.1), at3(32.9, lv[0] + 0.14, DOOR + 1.35), 0.06, 0.08);
}

/** The low hall in front of the tower: brick below, dark glass above, a sloping roof that overhangs (pic 6). */
function glassHall(ground, tall) {
  const { u, v } = HALL;
  const top = DOOR + STOREY;
  ubox(ground, "brick", u, v, [0, DOOR]);
  tall.wall("white", at(u[0] - 0.04, 19), at(u[0] - 0.04, 21.6), [WAY + 0.9, WAY + 2.1], 0.05); // a whiteboard (pic 6)
  tall.wall("black", at(u[0] - 0.04, 22.6), at(u[0] - 0.04, 24.2), [WAY, WAY + 2.3], 0.05);
  const corners = [[u[0], v[0]], [u[0], v[1]], [u[1], v[1]], [u[1], v[0]]].map(([a, b]) => at(a, b));
  for (let i = 0; i < 3; i += 1) tall.glazing(corners[i], corners[i + 1], [DOOR, top - 0.2], { bay: 1.8, glass: "glassDark" });
  tall.glazing(at(u[0], v[0]), at(LANDING[1], v[0]), [DOOR, top - 0.2], { bay: 1.6 });
  ubox(tall, "slate", u, v, [top - 0.2, top]);
  tall.plate("slate", [at3(u[0] - 1.6, v[0] - 0.6, top + 0.3), at3(u[0] - 1.6, v[1] + 1.4, top + 0.3), at3(u[1] + 0.4, v[1] + 1.4, top + 1.3), at3(u[1] + 0.4, v[0] - 0.6, top + 1.3)], 0.25);
  for (const w of [v[0] + 2, (v[0] + v[1]) / 2, v[1] - 1]) tall.rod("steel", at3(u[0], w, top - 0.2), at3(u[0] - 1.4, w, top + 0.3), 0.04, 0.04, 6);
}

export function novusCourt(ground, tall) {
  courtyard(ground, tall);
  tiers(ground, tall);
  pergolaStairs(ground, tall);
  novusFront(ground, tall);
  glassHall(ground, tall);
}
