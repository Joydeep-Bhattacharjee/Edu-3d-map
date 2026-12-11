/** Admissions and offices: two storeys, a flat planted roof and a balcony of creepers. */
import { DetailedPart as Part } from "./details.mjs";
import { FLOOR, seeded } from "./kit.mjs";

export const ORIGIN = { e: -20.4, n: -30 };

const SOUTH = [[-31.5, -26.8], [-13.4, -26.8], [-13.4, -47.5], [-31.5, -43]];
const NORTH = { e: [-31.7, -23.2], n: [-26.8, -12.6] };
const FRONT = [[-9, -28.2], [-12.8, -42]]; // the ground floor's glass runs at an angle under the balcony
const DOORWAY = [-25, -21]; // the corridor to the academic building

function walls(part, base) {
  part.facade(SOUTH[3], SOUTH[2], base);
  part.facade([-31.5, -43], [-31.5, -26.8], base, { spacing: 6 });
  part.facade([NORTH.e[1], DOORWAY[1]], [NORTH.e[1], NORTH.n[1]], base, { spacing: 0 });
  part.facade([NORTH.e[1], NORTH.n[0]], [NORTH.e[1], DOORWAY[0]], base, { spacing: 0 });
  part.facade([NORTH.e[0], NORTH.n[1]], [NORTH.e[1], NORTH.n[1]], base);
  part.facade([NORTH.e[0], DOORWAY[1]], [NORTH.e[0], NORTH.n[1]], base, { spacing: 0 });
}

function cornerTower(part, [h0, h1]) {
  part.prism("brick", [[-14, -28.4], [-8.5, -28.4], [-8.5, -27.2], [-12.6, -26.2], [-14, -26.2]], [h0, h1]);
}

function lobby(part) {
  part.box("wood", [-29, -20], [-39.6, -38.6], [0.2, 1.2]);
  for (let i = 0; i < 6; i += 1) part.box("white", [-28.4 + i * 1.5, -27.6 + i * 1.5], [-39.2, -39.1], [1.2, 1.7]);
  part.box("yellow", [-21, -18], [-33.4, -32.4], [0.2, 0.9]);
  part.box("green", [-25, -22], [-35.2, -34.2], [0.2, 0.9]);
  part.stairs("wood", [-27, -31, 0.2], [-30, -31, FLOOR], 2, 12);
}

function ground() {
  const part = new Part("ADM_F0", ORIGIN);
  part.prism("wood", [SOUTH[0], FRONT[0], FRONT[1], SOUTH[2], SOUTH[3]], [0, 0.2]);
  part.box("stone", NORTH.e, NORTH.n, [0, 0.2]);
  walls(part, 0);
  part.glazing(FRONT[0], FRONT[1], [0.5, FLOOR - 0.1], { bay: 1.2 });
  part.wall("stoneDark", FRONT[0], FRONT[1], [0, 0.5], 0.3);
  part.facade(FRONT[1], SOUTH[2], 0, { spacing: 0 });
  part.facade([-23.2, -26.8], [-20.5, -26.8], 0, { spacing: 0 });
  // Doors from the courtyard, on a threshold that meets its paving.
  for (const [from, to] of [[-20.5, -18.9], [-16.7, -15]]) part.glazing([from, -26.8], [to, -26.8], [0.2, FLOOR - 0.4]);
  part.openDoors([-18.9, -26.8], [-16.7, -26.8], [0.2, FLOOR - 0.4], [0, -1]);
  part.box("stone", [-23, -13.4], [-28.3, -26.8], [0, 0.18]);
  part.wall("cream", [-20.5, -26.8], [-15, -26.8], [FLOOR - 0.4, FLOOR], 0.44);
  cornerTower(part, [0, FLOOR]);
  lobby(part);
  return part;
}

function upper(random) {
  const part = new Part("ADM_F1", ORIGIN);
  part.prism("stone", SOUTH, [FLOOR, FLOOR + 0.2]);
  part.box("stone", NORTH.e, NORTH.n, [FLOOR, FLOOR + 0.2]);
  walls(part, FLOOR);
  part.facade(SOUTH[0], SOUTH[1], FLOOR, { spacing: 0 });
  part.facade(SOUTH[1], SOUTH[2], FLOOR, { spacing: 0 });
  for (const n of [-31, -34.5, -38]) part.box("white", [-13.3, -13.05], [n - 1.2, n + 1.2], [FLOOR + 0.7, FLOOR + 2.5]);
  part.box("black", [-13.3, -13.1], [-46.5, -41.5], [FLOOR + 0.4, FLOOR + 2.6]);
  part.prism("cream", [[-13.4, -28.2], FRONT[0], FRONT[1], [-13.4, -42]], [FLOOR, FLOOR + 0.3]);
  part.railing(FRONT[0], FRONT[1], FLOOR + 0.3);
  part.vines(FRONT[0], FRONT[1], FLOOR + 0.8, random, 2);
  cornerTower(part, [FLOOR, 2 * FLOOR + 0.5]);
  part.prism("cream", [[-14.1, -28.5], [-8.4, -28.5], [-8.4, -27.1], [-12.6, -26.1], [-14.1, -26.1]], [FLOOR + 0.1, FLOOR + 0.4]);
  // The glass-fronted offices on both sides of a corridor.
  for (const n of [-33, -36]) part.glazing([-30, n], [-18, n], [FLOOR + 0.2, FLOOR + 2.6], { bay: 2 });
  return part;
}

function roof() {
  const part = new Part("ADM_F2", ORIGIN);
  const top = 2 * FLOOR;
  part.prism("concrete", [[-32, -26.8], [-12.9, -26.3], [-12.9, -48.2], [-32, -43.4]], [top, top + 0.3]);
  part.box("concrete", [-32, -22.7], [-26.8, -12.1], [top, top + 0.3]);
  part.pots([-13.4, -27], [-13.4, -47], top + 0.3);
  part.pots([-23.2, -12.8], [-23.2, -26], top + 0.3);
  part.pots([-22.4, -27], [-14, -27], top + 0.3);
  for (let i = 0; i < 4; i += 1) {
    const e = -30 + i * 3.4;
    part.plate("solar", [[e, -35, top + 1], [e + 3, -35, top + 1], [e + 3, -31, top + 2.5], [e, -31, top + 2.5]], 0.12);
    for (const n of [-34.6, -31.4]) part.rod("steel", [e + 1.5, n, top + 0.3], [e + 1.5, n, top + (n < -33 ? 1 : 2.2)], 0.07);
  }
  return part;
}

export function admissionsBuilding() {
  return [ground(), upper(seeded(7)), roof()];
}
