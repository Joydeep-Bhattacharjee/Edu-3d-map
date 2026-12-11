/** The cafeteria: glass walls under a roof terrace, and the brick wall that carries the LED screen. */
import { DetailedPart as Part } from "./details.mjs";
import { FLOOR, seeded } from "./kit.mjs";

export const ORIGIN = { e: -14.5, n: -5.5 };

const OUTLINE = [[-21.3, -13.8], [-11.5, -13.8], [-9.2, -1], [-12.8, 3.2], [-16.6, -2.2], [-21.3, -5.2]];

function furniture(part) {
  for (let row = 0; row < 3; row += 1) {
    for (let col = 0; col < 2; col += 1) {
      const [e, n] = [-19.2 + col * 3.6, -11.8 + row * 2.4];
      part.box("black", [e, e + 2.6], [n, n + 0.8], [0.8, 0.9]);
      part.box("black", [e + 1.2, e + 1.4], [n + 0.3, n + 0.5], [0.2, 0.8]);
      for (let seat = 0; seat < 4; seat += 1) {
        const x = e + 0.1 + seat * 0.65;
        part.box((seat + row) % 2 ? "red" : "blue", [x, x + 0.45], [n - 0.6, n - 0.15], [0.2, 0.75]);
        part.box((seat + col) % 2 ? "blue" : "red", [x, x + 0.45], [n + 0.95, n + 1.4], [0.2, 0.75]);
      }
    }
  }
  part.box("wood", [-14.5, -11.2], [-3.4, -2.6], [0.2, 1.2]);
}

function ground(random) {
  const part = new Part("CAF_F0", ORIGIN);
  const [sw, se, ne, top, nw, w] = OUTLINE;
  const east = [-11.1, -11.6];
  part.prism("wood", OUTLINE, [0, 0.2]);
  for (const [from, to] of [[-20.2, -17.6], [-15, se[0] - 0.3]]) part.glazing([from, sw[1]], [to, sw[1]], [0.2, FLOOR - 0.5]);
  part.openDoors([-17.45, sw[1]], [-15.15, sw[1]], [0.2, FLOOR - 0.5], [0, -1]); // between the two posts: photo 26
  for (const e of [-17.6, -15]) part.box("wood", [e - 0.15, e + 0.15], [sw[1] - 0.2, sw[1] + 0.2], [0, FLOOR - 0.4]);
  part.wall("brick", sw, [-20.2, sw[1]], [0, FLOOR], 0.5);
  part.wall("black", sw, se, [FLOOR - 0.5, FLOOR], 0.3);
  part.vines([-20.2, sw[1] - 0.2], [se[0], se[1] - 0.2], FLOOR + 0.2, random, 0.9);
  part.glazing(east, ne, [0.4, FLOOR - 0.4], { bay: 1.3 });
  part.wall("stoneDark", east, ne, [0, 0.4], 0.3);
  part.wall("black", east, ne, [FLOOR - 0.4, FLOOR], 0.3);
  part.vines([-10.9, -11.6], [ne[0] + 0.2, ne[1]], FLOOR + 0.4, random, 2);
  part.facade(ne, top, 0, { spacing: 0 });
  part.facade(top, nw, 0, { spacing: 0 });
  part.facade(w, sw, 0, { spacing: 0 });
  part.glazing(nw, w, [0.2, FLOOR - 0.5]);
  part.wall("black", nw, w, [FLOOR - 0.5, FLOOR], 0.3);
  part.wall("pink", [-20.9, -12.8], [-20.9, -5.6], [0.2, 2.6], 0.1);
  // The brick wall with the screen, facing the plaza.
  part.box("brick", [-11.8, -7.6], [-14.5, -11.6], [0, 5]);
  part.box("cream", [-11.9, -7.5], [-14.6, -11.5], [3.8, 4.1]);
  part.box("gold", [-7.65, -7.42], [-14.2, -11.9], [1.6, 3.5]);
  part.box("screen", [-7.5, -7.35], [-14.05, -12.05], [1.75, 3.35]);
  furniture(part);
  return part;
}

function terrace(random) {
  const part = new Part("CAF_F1", ORIGIN);
  const base = FLOOR + 0.3;
  part.prism("tile", OUTLINE, [FLOOR, base]);
  part.box("lawn", [-21, -12], [-13.6, -12], [base, base + 0.15]);
  for (const [a, b] of [[OUTLINE[4], OUTLINE[5]], [OUTLINE[5], OUTLINE[0]], [[-11.1, -11.4], OUTLINE[2]], [OUTLINE[2], OUTLINE[3]]]) part.railing(a, b, base);
  part.vines(OUTLINE[4], OUTLINE[5], base + 0.2, random, 1.2);
  part.pots([-11.6, -10.8], [-9.9, -2], base, 1.8);
  return part;
}

export function cafeteriaBuilding() {
  const random = seeded(21);
  return [ground(random), terrace(random)];
}
