/**
 * Inside Novus, in the frame of novusFrame.mjs (u north, v east): the stairs and the lift that run through every
 * floor, the ground floor's red walls (owner's pics 16-18), the 2nd floor's hall (pics 30-36), the 3rd floor's
 * help desk and offices (pics 25-29), the 4th floor's lounge and Female Common Room (pics 52-62), the 5th floor's
 * prayer room and Male Common Room (pics 67-71, 77-82) and the 6th floor's classrooms and two lifts (76, 90-96).
 *
 * What the photos show: the stairs turn back at a landing by the louvred windows and come up at one end of the
 * 2nd-floor hall (30, 31, 35, 36). The hall runs from there to a door with a round window; the lift is beside that
 * door on the right, with a yellow wall before it (32, 34), as the ground floor's lift stands beside the red wall
 * with a beige wall before it (17). On the hall's left a corridor runs off to a dark blue door, past a frosted glass
 * door (33); on its right are a frosted and a dark glass double door (36). Which way the hall points, where the
 * stairs stand in the tower and all sizes are estimates: the lift must stand over the ground floor's, the stairs must
 * miss the entrance from the NOVUS door, and the corridor needs room to the west.
 */
import { FLOOR } from "./kit.mjs";
import { BASE, at, at3, quad } from "./novusFrame.mjs";

/** The stairwell: a landing by the south wall, then two lanes, up south from a floor and back north to the next. */
const STAIRS = { landing: [36.35, 37.8], run: [37.8, 40.4], lanes: [[12.2, 13.8], [13.8, 15.4]], steps: 9 };
const HALL = { v: [12.2, 15.4], end: 47.9 }; // the hall is as wide as the stairwell and runs north from it
const LIFT = { u: [45.6, 47.9], v: [15.4, 17.7], door: [46.2, 47.2] };
const BEFORE_LIFT = { u: [44.5, 45.6], v: [14.9, 15.6] }; // the yellow (2nd floor) or beige (ground floor) wall
const CORRIDOR = { u: [43, 44.6], end: 4 }; // runs west from the hall
/**
 * The 4th floor's octagon-tile corridor, north through a doorway in the hall's end wall to the tower's north wall
 * (pics 53, 60, 62). The doorway is wider than in the photos, so that one can walk through it.
 */
const NORTH = { door: [12.2, 13.5], v: [12.2, 14], end: 49.93 };
const WALL = 0.2;

const floorOf = (level) => BASE + level * FLOOR + 0.2;
const ceilingOf = (level) => BASE + (level + 1) * FLOOR;
const block = (part, name, u, v, heights) => part.prism(name, quad(u, v), heights);

/** What each floor above the ground floor leaves open for the stairs. */
export const stairwell = () => quad([STAIRS.landing[0], STAIRS.run[1]], [STAIRS.lanes[0][0], STAIRS.lanes[1][1]]);

/** Up to the next floor: south to the landing, then back north (pics 30, 31 and 35). */
function stairsUp(part, level) {
  const from = floorOf(level);
  const half = FLOOR / 2;
  const [[a0, a1], [b0, b1]] = STAIRS.lanes;
  const [south, north] = STAIRS.run;
  part.flight("maroon", at3(north, (a0 + a1) / 2, from), at3(south, (a0 + a1) / 2, from + half), a1 - a0, STAIRS.steps);
  block(part, "maroon", STAIRS.landing, [a0, b1], [from + half - 0.25, from + half]);
  part.flight("maroon", at3(south, (b0 + b1) / 2, from + half), at3(north, (b0 + b1) / 2, from + FLOOR), b1 - b0, STAIRS.steps);
  part.beam("steel", at3(north, a1, from + 0.95), at3(south, a1, from + half + 0.95), 0.05, 0.05);
  part.beam("steel", at3(south, a1, from + half + 0.95), at3(north, a1, from + FLOOR + 0.95), 0.05, 0.05);
}

/** The stairwell's side walls, the lift in its grey tiles with the steel door facing the hall, and the stairs. */
function core(part, level, isTop) {
  const storey = [floorOf(level), ceilingOf(level)];
  const [west, east] = HALL.v;
  for (const v of [[west - WALL, west], [east, east + WALL]]) block(part, "cream", [STAIRS.landing[0], STAIRS.run[1]], v, storey);
  block(part, "slate", LIFT.u, LIFT.v, storey);
  block(part, "stainless", LIFT.door, [LIFT.v[0] - 0.04, LIFT.v[0]], [storey[0], storey[0] + 2.2]);
  if (!isTop) stairsUp(part, level);
  // On the top floor nothing goes on up: a rail where the next flight would start.
  else part.wall("steel", at(STAIRS.run[1] + 0.05, STAIRS.lanes[0][0]), at(STAIRS.run[1] + 0.05, STAIRS.lanes[0][1]), [storey[0], storey[0] + 1], 0.05);
}

/** Ground floor: the red "EDU GRADUATE ATTRIBUTE" wall at the end, the red AMBITION wall on the left (pics 16, 17). */
function lobby(part) {
  const [floor, top] = [floorOf(0), floorOf(0) + 2.9];
  const [west, east] = HALL.v;
  block(part, "red", [HALL.end, HALL.end + 0.3], [west - WALL, east], [floor, top]);
  block(part, "white", [HALL.end - 0.04, HALL.end], [12.8, 14.8], [floor + 1, floor + 2.2]);
  block(part, "red", [44.2, HALL.end], [west - WALL, west], [floor, top]);
  block(part, "cream", BEFORE_LIFT.u, BEFORE_LIFT.v, [floor, top]);
}

/**
 * What the 2nd and 3rd floors share (pics 28 and 33, both taken facing the corridor; 26, 29, 34-36): on the hall's
 * left a red notice board, then the corridor west under a low header, with a tall glass double door just inside it
 * and double doors at its far end, then a poster right beside it. A wall closes the hall's far end.
 */
function westSide(part, level, { mouthDoor, endDoor, poster, tray, opening = null, hasEndWall = true, nook = null }) {
  const floor = floorOf(level);
  const storey = [floor, ceilingOf(level)];
  const [west] = HALL.v;
  const [c0, c1] = CORRIDOR.u;
  const door = [floor, floor + 2.2];
  block(part, "cream", [STAIRS.run[1], c0], [west - WALL, west], storey);
  block(part, "cream", [c1, HALL.end + WALL], [west - WALL, west], storey);
  block(part, "cream", [c0, c1], [west - WALL, west], [storey[1] - 0.45, storey[1]]);
  block(part, "cream", [c0 - WALL, c0], [CORRIDOR.end, west - WALL], storey);
  block(part, "cream", [c1, c1 + WALL], [nook ? nook[1] : CORRIDOR.end, west - WALL], storey); // open to a nook at its end
  block(part, "cream", [c0 - WALL, c1 + WALL], [CORRIDOR.end - WALL, CORRIDOR.end], storey);
  if (hasEndWall) endWall(part, [west - WALL, LIFT.v[0] + WALL], opening, storey);
  block(part, "red", [41.6, 42.6], [west, west + 0.04], [floor + 1, floor + 2.1]);
  // The glass double door in a steel frame, on the corridor's left just inside it.
  const glassDoor = [10.5, 11.8];
  block(part, mouthDoor, [c0, c0 + 0.04], glassDoor, [floor, floor + 2.45]);
  for (const v of [...glassDoor, (glassDoor[0] + glassDoor[1]) / 2]) block(part, "steel", [c0, c0 + 0.07], [v - 0.03, v + 0.03], [floor, floor + 2.45]);
  block(part, endDoor, [43.3, 44.3], [CORRIDOR.end, CORRIDOR.end + 0.04], door);
  if (poster) {
    block(part, "white", [44.9, 45.9], [west, west + 0.03], [floor + 1.3, floor + 2.4]);
    block(part, poster, [45, 45.8], [west + 0.03, west + 0.05], [floor + 1.4, floor + 2.3]);
  }
  // The perforated cable tray along the corridor's left, under the ceiling.
  block(part, tray, [c0 + 0.05, c0 + 0.5], [CORRIDOR.end, west], [storey[1] - 0.6, storey[1] - 0.45]);
}

/** The wall across the hall's far end, with a doorway in it on the 4th floor. */
function endWall(part, [v0, v1], opening, storey) {
  const across = [HALL.end, HALL.end + WALL];
  if (!opening) return block(part, "cream", across, [v0, v1], storey);
  block(part, "cream", across, [v0, opening[0]], storey);
  block(part, "cream", across, [opening[1], v1], storey);
  block(part, "cream", across, opening, [storey[0] + 2.1, storey[1]]);
}

/** Something on the corridor's right-hand wall, between v0 and v1. */
const onCorridorRight = (part, name, [v0, v1], heights) => block(part, name, [CORRIDOR.u[1] - 0.05, CORRIDOR.u[1]], [v0, v1], heights);

/** The 2nd floor (pics 30-36), as one walks up the stairs and on north through the hall. */
function hall(part) {
  const floor = floorOf(1);
  const storey = [floor, ceilingOf(1)];
  const [west, east] = HALL.v;
  westSide(part, 1, { mouthDoor: "frosted", endDoor: "navy", poster: "black", tray: "white" }); // the STOP poster
  onCorridorRight(part, "stoneDark", [8.6, 9.3], [floor + 0.8, floor + 1.8]); // a grey box on the wall (pic 33)
  // Right side: a dark glass and a frosted glass double door, then the yellow wall before the lift.
  block(part, "cream", [STAIRS.run[1], BEFORE_LIFT.u[0]], [east, east + WALL], storey);
  block(part, "mustard", BEFORE_LIFT.u, BEFORE_LIFT.v, storey);
  block(part, "stoneDark", [41, 42.8], [east - 0.04, east], [floor, floor + 2.3]);
  block(part, "frosted", [43, 44.3], [east - 0.04, east], [floor, floor + 2.3]);
  // The end: the door with the round window, a red bench on its left, fire extinguishers on its right.
  block(part, "white", [HALL.end - 0.04, HALL.end], [12.9, 13.9], [floor, floor + 2.2]);
  part.rod("glassDark", at3(HALL.end - 0.07, 13.4, floor + 1.6), at3(HALL.end, 13.4, floor + 1.6), 0.16, 0.16, 8);
  block(part, "maroon", [HALL.end - 0.55, HALL.end], [12.25, 12.85], [floor, floor + 0.45]);
  extinguishers(part, floor, [14.2, 14.4]);
  block(part, "white", [44, 44.3], [west, east], [storey[1] - 0.5, storey[1] - 0.42]); // cable tray across the hall
}

const extinguishers = (part, floor, vs) => {
  for (const v of vs) part.rod("red", at3(HALL.end - 0.15, v, floor), at3(HALL.end - 0.15, v, floor + 0.6), 0.08, 0.08, 6);
};

/**
 * The 3rd floor (pics 25-29 and 31). Off the stairs to the right (where pic 27 was taken, the owner said on
 * 2026-12-14): the LOGISTICS & FACILITIES glass wall beside the stairwell, the ENGLISH FACULTY door at the end of a
 * short recess, the FACULTY AREA glass doors facing the hall, and the help desk before the beige wall and the lift.
 * On the left as on the 2nd floor, with blue seats; the far wall is plain, with a water stand and extinguishers.
 */
function helpDesk(part) {
  const floor = floorOf(2);
  const storey = [floor, ceilingOf(2)];
  const [west, east] = HALL.v;
  const door = [floor, floor + 2.2];
  const bay = { u: [STAIRS.run[1], BEFORE_LIFT.u[0]], back: 17.2 };
  const recess = { u: [STAIRS.run[1] + 0.1, 41.5], end: 18.8 };
  westSide(part, 2, { mouthDoor: "glass", endDoor: "frosted", poster: "green", tray: "stainless" }); // the PDA poster
  // Pic 28: blue seats under the poster; on the corridor's right a white screen, then a dark doorway with a bin.
  for (const u of [[45, 45.55], [45.6, 46.15]]) block(part, "navy", u, [west, west + 0.55], [floor, floor + 0.45]);
  onCorridorRight(part, "white", [9.6, 10.3], [floor + 0.9, floor + 2]);
  onCorridorRight(part, "stoneDark", [6, 6.9], door);
  part.rod("orange", at3(CORRIDOR.u[1] - 0.25, 7.15, floor), at3(CORRIDOR.u[1] - 0.25, 7.15, floor + 0.4), 0.16, 0.18, 6);
  // Logistics & Facilities: smoked glass along the stairwell side, its grey door by the hall (pics 26, 27).
  block(part, "smoked", [bay.u[0], bay.u[0] + 0.1], [east, recess.end + WALL], storey);
  block(part, "slate", [bay.u[0] + 0.1, bay.u[0] + 0.14], [15.8, 16.8], door);
  // The recess to the English Faculty's white door.
  block(part, "cream", [recess.u[1], recess.u[1] + WALL], [bay.back, recess.end + WALL], storey);
  block(part, "cream", recess.u, [recess.end, recess.end + WALL], storey);
  block(part, "white", [recess.u[0] + 0.1, recess.u[1] - 0.1], [recess.end - 0.04, recess.end], door);
  // The wall facing the hall: the Faculty Area's frosted double doors, then the help desk against it under a fan.
  block(part, "cream", [recess.u[1], bay.u[1] + WALL], [bay.back, bay.back + WALL], storey);
  block(part, "frosted", [41.8, 43], [bay.back - 0.04, bay.back], [floor, floor + 2.3]);
  block(part, "wood", [43.4, 44.4], [15.9, 16.5], [floor, floor + 0.75]);
  block(part, "cream", [bay.u[1], bay.u[1] + WALL], [east, bay.back + WALL], storey);
  block(part, "cream", BEFORE_LIFT.u, BEFORE_LIFT.v, storey);
  // The far end: a water dispenser on a stand, a yellow crate, extinguishers.
  block(part, "wood", [HALL.end - 0.45, HALL.end], [12.3, 12.75], [floor, floor + 0.8]);
  block(part, "white", [HALL.end - 0.4, HALL.end - 0.05], [12.35, 12.7], [floor + 0.8, floor + 1.3]);
  block(part, "yellow", [HALL.end - 0.45, HALL.end], [12.9, 13.4], [floor, floor + 0.35]);
  extinguishers(part, floor, [13.6, 13.85]);
  block(part, "steel", [42.9, 43.2], [west, bay.back], [storey[1] - 0.5, storey[1] - 0.42]); // black cable tray
}

/** Part of a ring round [u, v] from radius r0 to r1, between two angles counted from v towards u. */
function arc(part, name, [cu, cv], [r0, r1], [from, to], heights, steps = 3) {
  const turns = Array.from({ length: steps + 1 }, (_, i) => ((from + ((to - from) * i) / steps) * Math.PI) / 180);
  const ring = (r) => turns.map((a) => at(cu + r * Math.sin(a), cv + r * Math.cos(a)));
  part.prism(name, [...ring(r1), ...ring(r0).reverse()], heights);
}

/** The round lounge sofa (pics 53, 58, 61): a curved back and a seat inside it, in four colours, open to the east. */
function roundSofa(part, centre, floor) {
  const pieces = [["yellow", [20, 60]], ["orange", [80, 150]], ["navy", [150, 230]], ["maroon", [230, 290]]];
  for (const [name, angles] of pieces) {
    arc(part, name, centre, [0.6, 0.8], angles, [floor, floor + 0.8]);
    arc(part, name, centre, [0.2, 0.6], angles, [floor, floor + 0.42]);
  }
}

/**
 * The 4th floor (pics 52-62). Up the stairs the hall has grey wood-look planks and a black cable tray (53). On the left
 * as below: the red board with the blue "PLEASE USE DUSTBIN" bin, the corridor west, the PDA poster (56, 58, 62). On
 * the right a lounge: the round sofa, the blue mural glass along the stairwell side, the Female Common Room's light
 * blue frosted and clear glass doors at the back (61), a fan on the wall before the lift (53). A mat lies before the
 * lift (59) and the rough doorway at the end (62), through which the octagon-tile corridor runs north (60).
 */
function lounge(part) {
  const floor = floorOf(3);
  const storey = [floor, ceilingOf(3)];
  const [west, east] = HALL.v;
  const bay = { u: [STAIRS.run[1], BEFORE_LIFT.u[0]], back: 19 };
  westSide(part, 3, { mouthDoor: "glass", endDoor: "frosted", poster: "green", tray: "steel", opening: NORTH.door });
  block(part, "blue", [42.05, 42.6], [west, west + 0.5], [floor, floor + 1]); // the bin under the red board
  onCorridorRight(part, "stoneDark", [8.2, 8.9], [floor + 1.7, floor + 2.2]); // a grille (56)
  part.rod("red", at3(CORRIDOR.u[1] - 0.2, CORRIDOR.end + 0.25, floor), at3(CORRIDOR.u[1] - 0.2, CORRIDOR.end + 0.25, floor + 0.6), 0.08, 0.08, 6);
  // The lounge: mural glass on the south, the common room's doors at the back, a plain wall on the north.
  block(part, "mural", [bay.u[0], bay.u[0] + 0.1], [east, bay.back + WALL], storey);
  block(part, "frosted", [bay.u[0] + 0.1, 41.45], [bay.back, bay.back + 0.1], storey);
  block(part, "cream", [41.45, 41.75], [bay.back, bay.back + WALL], storey);
  block(part, "glassDark", [41.75, 42.85], [bay.back, bay.back + 0.06], [floor, floor + 2.3]);
  block(part, "cream", [41.75, 42.85], [bay.back, bay.back + WALL], [floor + 2.3, storey[1]]);
  block(part, "navy", [42, 42.6], [bay.back - 0.03, bay.back], [floor + 2.35, floor + 2.7]); // FEMALE COMMON ROOM
  block(part, "cream", [42.85, bay.u[1] + WALL], [bay.back, bay.back + WALL], storey);
  block(part, "cream", [bay.u[1], bay.u[1] + WALL], [east, bay.back + WALL], storey);
  block(part, "white", [bay.u[1] - 0.08, bay.u[1]], [16.6, 17], [floor + 2.2, floor + 2.55]); // the fan
  block(part, "cream", BEFORE_LIFT.u, BEFORE_LIFT.v, storey);
  roundSofa(part, [42.5, 16.9], floor);
  block(part, "steel", [41.8, 42.1], [west, bay.back], [storey[1] - 0.55, storey[1] - 0.45]); // black cable tray
  block(part, "black", [46, HALL.end], [west + 0.1, east - 0.05], [floor, floor + 0.015]); // the mat
  northCorridor(part, floor, storey);
}

/**
 * Through the doorway (pics 60, 62, 57): octagon tiles, a red FIRE EXIT door and the SoSET Faculty Area's glass
 * door on the left, an office's frosted glass over a low wall on the right, a barred window at the end.
 */
function northCorridor(part, floor, storey) {
  const [west, east] = NORTH.v;
  const along = [HALL.end + WALL, NORTH.end];
  block(part, "octagon", [HALL.end, NORTH.end], [west, east], [floor, floor + 0.01]);
  block(part, "cream", along, [west - WALL, west], storey);
  block(part, "red", [48.2, 48.95], [west, west + 0.04], [floor, floor + 2.1]); // FIRE EXIT
  block(part, "frosted", [49.05, 49.85], [west, west + 0.03], [floor, floor + 2.2]); // FACULTY AREA SoSET
  block(part, "cream", along, [east, east + 0.1], [floor, floor + 1]);
  block(part, "frosted", along, [east, east + 0.06], [floor + 1, floor + 2.4]);
  block(part, "cream", along, [east, east + 0.1], [floor + 2.4, storey[1]]);
  block(part, "louvre", [NORTH.end - 0.04, NORTH.end], [12.5, 13.7], [floor + 0.9, floor + 2.4]); // window grille
  // The doorway's rough frame: a strip down the west wall, a post on the end wall, a head across.
  const [d0, d1] = NORTH.door;
  block(part, "wood", [HALL.end, HALL.end + WALL], [d0, d0 + 0.03], [floor, floor + 2.1]);
  block(part, "wood", [HALL.end - 0.03, HALL.end], [d1, d1 + 0.06], [floor, floor + 2.1]);
  block(part, "wood", [HALL.end - 0.03, HALL.end], [d0, d1 + 0.06], [floor + 2.04, floor + 2.1]);
}

/** Where the inside of the tower's east wall stands at u (the east side of OUTLINE in novus.mjs, less half the wall). */
const eastWallAt = (u) => 17.91 + (u - 36.23) * 0.48 - 0.17;

/** An oval seen from above round [u, v], `along` from its middle to its ends along u and `across` to its sides. */
function oval(part, name, [cu, cv], [along, across], heights, steps = 10) {
  const corners = Array.from({ length: steps }, (_, i) => (2 * Math.PI * i) / steps);
  part.prism(name, corners.map((a) => at(cu + along * Math.cos(a), cv + across * Math.sin(a))), heights);
}

/**
 * The 5th floor (pics 67-71, 77-82; Novus Classroom-502 is the frosted door at the end of the corridor, 68 and 80).
 * Up the stairs as below: planks, a black cable tray, the red board and the corridor west with a pull-down screen on
 * its right (68); a white poster, then the purple bin and extinguishers in the far corner (69, 81). The lift stands
 * in grey tiles with the PDA poster beside it (67). On the right, a red sofa with a dark blue back before a wooden
 * door (70, 82), and beside it, by the stairs, a wide opening into a lobby with grey floor tiles (81, 82).
 */
function prayerFloor(part) {
  const floor = floorOf(4);
  const storey = [floor, ceilingOf(4)];
  const [west] = HALL.v;
  const side = { u: [STAIRS.run[1] - 0.2, BEFORE_LIFT.u[0] + WALL], v: [16.4, 16.6], opening: [40.6, 42.7] };
  westSide(part, 4, { mouthDoor: "glass", endDoor: "frosted", poster: "white", tray: "steel" });
  onCorridorRight(part, "white", [8.6, 9.7], [floor + 1, floor + 2.1]); // the pull-down screen
  block(part, "lavender", [HALL.end - 0.5, HALL.end], [12.75, 13.3], [floor, floor + 1]); // the purple bin
  extinguishers(part, floor, [12.35, 12.55]);
  block(part, "white", [HALL.end - 0.08, HALL.end], [14.8, 15.2], [floor + 2.3, floor + 2.6]); // a fan (81)
  block(part, "slate", BEFORE_LIFT.u, BEFORE_LIFT.v, storey);
  block(part, "green", [44.9, 45.4], [BEFORE_LIFT.v[0] - 0.03, BEFORE_LIFT.v[0]], [floor + 1.3, floor + 2]); // PDA
  block(part, "steel", [41.5, 41.8], [west, side.v[0]], [storey[1] - 0.55, storey[1] - 0.45]); // black cable tray
  // The east side of the hall: a wide opening by the stairs, then the wooden door with glass above it.
  block(part, "cream", [side.u[0], side.opening[0]], side.v, storey);
  block(part, "cream", side.opening, side.v, [storey[1] - 0.45, storey[1]]);
  block(part, "cream", [side.opening[1], side.u[1]], side.v, storey);
  block(part, "wood", [43.45, 44.35], [side.v[0] - 0.04, side.v[0]], [floor, floor + 2.2]);
  block(part, "glassDark", [42.85, 44.45], [side.v[0] - 0.03, side.v[0]], [floor + 2.3, floor + 2.7]);
  oval(part, "red", [43.3, 15.45], [1, 0.45], [floor, floor + 0.42]);
  block(part, "navy", [42.8, 43.8], [15.38, 15.52], [floor + 0.42, floor + 0.85]);
  part.rod("orange", at3(46.4, 13.35, floor), at3(46.4, 13.35, floor + 0.42), 0.42, 0.42, 10); // the round pouf (81)
  prayerLobby(part, floor, storey, side);
}

/**
 * Through the opening (pics 77, 81, 82): grey floor tiles under a dark ceiling, the Male Common Room's glass door
 * and sign on the left, then the Male Prayer Room behind glass with a frosted band, mats in rows inside and shoes
 * on a mat before it, windows at the far end. A closed room lies behind the wooden door.
 */
function prayerLobby(part, floor, storey, side) {
  const south = side.u[0];
  const north = BEFORE_LIFT.u[0]; // the wall with the common room's door
  const room = { u: [side.opening[1], north], v: [side.v[1], 18.2] }; // behind the wooden door
  const prayer = { v: 19.6, end: NORTH.end };
  const tiles = [
    at(south, side.v[1]), at(south, eastWallAt(south)), at(prayer.end, eastWallAt(prayer.end)),
    at(prayer.end, prayer.v), at(north, prayer.v), at(north, side.v[1]),
  ];
  part.prism("stone", tiles, [floor, floor + 0.01]);
  part.prism("black", tiles, [storey[1] - 0.05, storey[1] - 0.03]);
  block(part, "cream", [south - WALL, south], [BEFORE_LIFT.v[1], eastWallAt(south) + 0.2], storey);
  block(part, "cream", [room.u[0], room.u[0] + WALL], room.v, storey);
  block(part, "cream", room.u, [room.v[1] - WALL, room.v[1]], storey);
  block(part, "cream", [north, north + WALL], [BEFORE_LIFT.v[1], prayer.v], storey);
  block(part, "glassDark", [north - 0.04, north], [18.25, 19.05], [floor, floor + 2.2]); // Male Common Room
  block(part, "black", [north - 0.03, north], [19.15, 19.5], [floor + 1.4, floor + 1.75]); // its sign
  // The prayer room: glass with a frosted band towards the lobby, a wall towards the common room.
  block(part, "glass", [north, north + 0.06], [prayer.v, eastWallAt(north) + 0.2], [floor, storey[1]]);
  block(part, "frosted", [north - 0.02, north], [prayer.v, eastWallAt(north)], [floor + 0.9, floor + 1.5]);
  block(part, "cream", [north + 0.06, prayer.end], [prayer.v - WALL, prayer.v], storey);
  for (const v of [20.1, 21.1]) block(part, "maroon", [north + 0.8, prayer.end - 0.6], [v, v + 0.75], [floor + 0.01, floor + 0.02]);
  block(part, "black", [north - 0.9, north - 0.05], [18.2, 20.6], [floor + 0.01, floor + 0.025]); // mats, shoes
}

/**
 * The second lift, with a gold door, north of the steel one (pics 90, 91): it shows from the 6th floor up. Below,
 * the end wall beside the steel lift (pics 17, 59, 67) would hide its shaft.
 */
function goldLift(part, level) {
  const storey = [floorOf(level), ceilingOf(level)];
  const box = { u: [LIFT.u[1], NORTH.end], v: LIFT.v };
  block(part, "slate", box.u, box.v, storey);
  block(part, "gold", [box.u[0] + 0.45, box.u[0] + 1.35], [box.v[0] - 0.04, box.v[0]], [storey[0], storey[0] + 2.2]);
}

/**
 * The 6th floor (pics 76, 90-96). Up the stairs (96): planks, a white cable tray, the red board on the left, and the
 * hall runs on past both lifts to a barred window with two desks under it (91, 92). Across from the corridor west,
 * the dark glass doors of Novus Classroom-601 and, in a recess, Classroom-602 (94); a fan and a box by the stairs
 * (76). By the lifts, under a wood-slat ceiling: beige marble, a long mat, a blue bin, and on the left a basket,
 * extinguishers and the red FIRE EXIT door (90, 91). The corridor (93) ends at frosted doors, with a water station
 * in a nook on its right (95).
 */
function classroomFloor(part) {
  const floor = floorOf(5);
  const storey = [floor, ceilingOf(5)];
  const [west, east] = HALL.v;
  const nook = { u: [CORRIDOR.u[1], 46.7], v: [CORRIDOR.end, 6.8] };
  westSide(part, 5, { mouthDoor: "glass", endDoor: "frosted", poster: null, tray: "white", hasEndWall: false, nook: nook.v });
  block(part, "cream", [HALL.end + WALL, NORTH.end], [west - WALL, west], storey);
  onCorridorRight(part, "steel", [8.5, 9.1], [floor + 1, floor + 1.9]); // a steel grille (93)
  waterNook(part, nook, floor, storey);
  classroomDoors(part, floor, storey);
  block(part, "white", [41.4, 41.7], [west, east], [storey[1] - 0.55, storey[1] - 0.45]); // white cable tray
  block(part, "slate", BEFORE_LIFT.u, BEFORE_LIFT.v, storey);
  goldLift(part, 5);
  // The lift lobby and on to the window.
  const lobby = { u: [CORRIDOR.u[1], NORTH.end], v: HALL.v };
  block(part, "marble", lobby.u, lobby.v, [floor, floor + 0.01]);
  block(part, "black", [44.7, 49.25], [13.95, east - 0.05], [floor + 0.01, floor + 0.025]); // the mat
  block(part, "wood", [BEFORE_LIFT.u[0], LIFT.u[1]], HALL.v, [storey[1] - 0.06, storey[1] - 0.04]); // slat ceiling
  part.rod("blue", at3(44.9, 12.45, floor), at3(44.9, 12.45, floor + 0.4), 0.15, 0.18, 6); // the basket
  for (const u of [45.9, 46.1, 48.3, 48.45]) part.rod("red", at3(u, west + 0.15, floor), at3(u, west + 0.15, floor + 0.6), 0.08, 0.08, 6);
  block(part, "red", [46.4, 47.3], [west, west + 0.04], [floor, floor + 2.1]); // FIRE EXIT
  block(part, "blue", [49.35, NORTH.end], [14.8, east - 0.05], [floor, floor + 1]); // the bin
  // Under the barred window, left of the middle (92): two desks, a brown chair and a black one. The rest stays
  // clear, so one can walk to the gold lift.
  block(part, "louvre", [NORTH.end - 0.04, NORTH.end], [12.4, 14.2], [floor + 0.9, floor + 2.4]);
  for (const v of [[12.3, 13.1], [13.2, 14]]) block(part, "white", [49.4, NORTH.end - 0.05], v, [floor, floor + 0.75]);
  for (const [name, v] of [["wood", 12.45], ["black", 13.35]]) {
    block(part, name, [48.95, 49.35], [v, v + 0.5], [floor, floor + 0.5]);
    block(part, name, [48.85, 48.95], [v, v + 0.5], [floor + 0.5, floor + 1]);
  }
}

/** Across the hall from the corridor (pic 94): Classroom-601's dark glass doors, and Classroom-602's in a recess. */
function classroomDoors(part, floor, storey) {
  const [, east] = HALL.v;
  const recess = { u: [42.3, 43.25], back: 15.9 };
  block(part, "cream", [STAIRS.run[1], recess.u[0]], [east, east + WALL], storey);
  block(part, "cream", [recess.u[1], BEFORE_LIFT.u[0]], [east, east + WALL], storey);
  block(part, "cream", recess.u, [recess.back, recess.back + WALL], storey);
  for (const u of [[recess.u[0] - 0.1, recess.u[0]], [recess.u[1], recess.u[1] + 0.1]]) block(part, "cream", u, [east + WALL, recess.back], storey);
  block(part, "marble", recess.u, [east, recess.back], [floor, floor + 0.01]);
  block(part, "glassDark", [43.4, 44.45], [east - 0.04, east], [floor, floor + 2.3]); // 601
  block(part, "glassDark", [recess.u[0] + 0.05, recess.u[1] - 0.05], [recess.back - 0.04, recess.back], [floor, floor + 2.3]); // 602
  for (const [u, v] of [[[43.9, 44.3], east - 0.06], [[42.4, 42.75], recess.back - 0.06]]) block(part, "yellow", u, [v, v + 0.02], [floor + 1.6, floor + 1.85]);
  block(part, "white", [40.9, 41.3], [east - 0.08, east], [floor + 2.2, floor + 2.55]); // a fan (76)
  block(part, "wood", [41.5, 42], [east - 0.5, east], [floor, floor + 0.35]); // a box on the floor
}

/** The nook at the corridor's end (pic 95): a black water counter with a filter above it, an extinguisher. */
function waterNook(part, nook, floor, storey) {
  block(part, "cream", [nook.u[0] + WALL, nook.u[1] + WALL], [nook.v[0] - WALL, nook.v[0]], storey);
  block(part, "cream", [nook.u[1], nook.u[1] + WALL], [nook.v[0] - WALL, nook.v[1] + WALL], storey);
  block(part, "cream", [nook.u[0], nook.u[1]], [nook.v[1], nook.v[1] + WALL], storey);
  block(part, "black", [nook.u[1] - 0.6, nook.u[1]], [nook.v[0] + 0.5, nook.v[1] - 0.2], [floor, floor + 0.9]);
  block(part, "blue", [nook.u[1] - 0.15, nook.u[1]], [5, 5.5], [floor + 1.4, floor + 2]);
  part.rod("red", at3(nook.u[1] - 0.15, nook.v[0] + 0.2, floor), at3(nook.u[1] - 0.15, nook.v[0] + 0.2, floor + 0.6), 0.08, 0.08, 6);
}

/** Everything inside one floor of the tower. */
export function inside(part, level, floors) {
  core(part, level, level === floors - 1);
  if (level === 0) lobby(part);
  if (level === 1) hall(part);
  if (level === 2) helpDesk(part);
  if (level === 3) lounge(part);
  if (level === 4) prayerFloor(part);
  if (level === 5) classroomFloor(part);
  if (level > 5) goldLift(part, level);
}
