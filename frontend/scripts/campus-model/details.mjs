/** What the campus buildings share: brick storeys, glass walls, creepers, pots and trees (seen in nearly every photo). */

import { FLOOR, Part, length2d, mix } from "./kit.mjs";

export class DetailedPart extends Part {
  /** Brick, a dark line and a cream band: how every storey of the campus is finished. */
  facade(a, b, base, { spacing = 4.5, height = FLOOR } = {}) {
    this.wall("brick", a, b, [base, base + height - 0.65], 0.3);
    this.wall("steel", a, b, [base + height - 0.65, base + height - 0.5], 0.36);
    this.wall("cream", a, b, [base + height - 0.5, base + height], 0.44);
    for (let h = base + 0.8; h < base + height - 1; h += 0.8) this.wall("brick", a, b, [h, h + 0.08], 0.37); // the courses that stand out
    if (spacing === 0) return;
    const count = Math.floor(length2d(a, b) / spacing);
    const half = 0.8 / length2d(a, b);
    for (let i = 0; i < count; i += 1) {
      const t = (i + 0.5) / count;
      this.wall("steel", mix(a, b, t - half * 1.08), mix(a, b, t + half * 1.08), [base + 0.72, base + 2.38], 0.4);
      this.wall("glassDark", mix(a, b, t - half), mix(a, b, t - half * 0.04), [base + 0.8, base + 2.3], 0.43);
      this.wall("glassDark", mix(a, b, t + half * 0.04), mix(a, b, t + half), [base + 0.8, base + 2.3], 0.43);
      this.wall("cream", mix(a, b, t - half * 1.15), mix(a, b, t + half * 1.15), [base + 2.4, base + 2.52], 0.6);
    }
  }

  glazing(a, b, [h0, h1], { bay = 1.6, glass = "glass" } = {}) {
    this.wall(glass, a, b, [h0, h1], 0.08);
    const count = Math.max(1, Math.round(length2d(a, b) / bay));
    for (let i = 0; i <= count; i += 1) {
      const [e, n] = mix(a, b, i / count);
      this.box("steel", [e - 0.06, e + 0.06], [n - 0.06, n + 0.06], [h0, h1]);
    }
    for (const h of [h0, h1]) this.wall("steel", a, b, [h - 0.08, h + 0.08], 0.14);
  }

  /** Two glass doors standing open between a and b, turned to the side that `swing` points to. */
  openDoors(a, b, [h0, h1], swing) {
    const leaf = Math.min(1.1, length2d(a, b) * 0.46);
    for (const [e, n] of [a, b]) {
      this.box("steel", [e - 0.08, e + 0.08], [n - 0.08, n + 0.08], [h0, h1]);
      this.wall("glass", [e, n], [e + swing[0] * leaf, n + swing[1] * leaf], [h0, h1 - 0.1], 0.06);
    }
    this.wall("steel", a, b, [h1 - 0.08, h1 + 0.08], 0.14);
  }

  railing(a, b, base) {
    for (const h of [0.35, 0.65, 1]) this.beam(h === 1 ? "wood" : "curb", [...a, base + h], [...b, base + h], h === 1 ? 0.12 : 0.05, h === 1 ? 0.1 : 0.05);
    const count = Math.max(1, Math.round(length2d(a, b) / 2));
    for (let i = 0; i <= count; i += 1) {
      const [e, n] = mix(a, b, i / count);
      this.box("curb", [e - 0.05, e + 0.05], [n - 0.05, n + 0.05], [base, base + 1]);
    }
  }

  /** The creepers that hang from every terrace. */
  vines(a, b, top, random, longest = 1.8) {
    const count = Math.round(length2d(a, b) / 0.45);
    for (let i = 0; i < count; i += 1) {
      const drop = 0.4 + random() * longest;
      this.wall(random() < 0.6 ? "vine" : "leaf", mix(a, b, i / count), mix(a, b, (i + 0.85) / count), [top - drop, top + 0.1 + random() * 0.35], 0.22);
    }
  }

  pots(a, b, base, step = 1.6) {
    const count = Math.max(1, Math.round(length2d(a, b) / step));
    for (let i = 0; i <= count; i += 1) {
      const [e, n] = mix(a, b, i / count);
      this.rod("concrete", [e, n, base], [e, n, base + 0.35], 0.25, 0.32, 7);
      this.plant("SHRUB", [e, n, base + 0.2], 0.62);
    }
  }

  tree(at, size) {
    this.plant("TREE", at, size);
  }
}
