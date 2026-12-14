/**
 * Building blocks for the low-poly campus models (PRD 10).
 * Places are in campus metres: [east, north, height]. glTF gets x = east, y = up, z = south.
 */
import { readFileSync, writeFileSync } from "node:fs";

import * as THREE from "three";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { mergeGeometries, mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";

/** Same as FLOOR_HEIGHT in src/features/map/sceneMath.ts: the camera and the labels rely on it. */
export const FLOOR = 3.4;

const PALETTE = {
  brick: "#a6452f", brickDark: "#86351f", cream: "#e6dcc6", white: "#f2f0e9", roof: "#b25a41", roofLight: "#c98570", roofSeam: "#9c4b35",
  concrete: "#bdb7a6", stone: "#a3a19b", stoneDark: "#5c5d5f", tile: "#dcc29c", wood: "#a06c36", steel: "#2b323b", black: "#23272d",
  road: "#cabda2", curb: "#e9e6dc", lawn: "#8fa763", field: "#a3b673", court: "#c98f80", hedge: "#5c8a3c", leaf: "#5f8f45", leafDark: "#43703a",
  vine: "#94b455", trunk: "#6f4d34", gold: "#c9992b", yellow: "#efb52c", pink: "#d63a66", red: "#cf372f", blue: "#2f7dc2",
  land: "#ebe6da", street: "#fbfaf6", block: "#ddd7ca", water: "#a5d0e8",
  green: "#3f9a50", solar: "#1c2836", screen: "#2a3136", book: "#8c5a3a",
  weathered: "#cfccc3", stain: "#9d998f", louvre: "#dddcd6",
  // The way into Novus: owner's pics 2-12 and 164.
  tin: "#8d969b", tinBlue: "#3d6e9e", rust: "#8e3f2f", stainless: "#c3c7cb", terracotta: "#b8562f", marigold: "#f08a1c", marigoldYellow: "#f2c21b",
  lavender: "#b39ddb", skyBlue: "#3d9be0", orange: "#f0812a", neon: "#ffb21a", slate: "#6e7377",
  // Inside Novus: pics 30-36.
  maroon: "#5b3330", mustard: "#d6c272", navy: "#24364f", frosted: "#b4d9d6", smoked: "#8ea59f",
  planks: "#a09b93", octagon: "#e6dcc3", mural: "#5d93cf", marble: "#e9e1d2",
  glass: { color: "#8fbccb", opacity: 0.42 }, glassDark: { color: "#3c5661", opacity: 0.85 }, canopy: { color: "#bfe0ec", opacity: 0.35 },
};

/**
 * The materials src/features/map/surfaces.ts covers with a texture. Only these keep texture coordinates: the rest
 * are plain colours, and leaving theirs out keeps the campus within its download size.
 */
const TEXTURED = new Set(JSON.parse(readFileSync(new URL("./textured.json", import.meta.url), "utf8")));

const materials = new Map();
function material(name) {
  const look = PALETTE[name];
  if (!look) throw new Error(`Unknown material: ${name}`);
  if (!materials.has(name)) {
    const { color, opacity = 1 } = typeof look === "string" ? { color: look } : look;
    materials.set(name, new THREE.MeshStandardMaterial({ name, color, opacity, transparent: opacity < 1, roughness: 0.9, metalness: 0 }));
  }
  return materials.get(name);
}

/** The same "random" numbers on every run, so a rebuilt model only changes where its code did. */
export function seeded(start) {
  let seed = start;
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const mix = (a, b, t) => a.map((value, i) => value + (b[i] - value) * t);
const point = ([e, n, h = 0]) => new THREE.Vector3(e, h, -n);
export const length2d = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);

const UP = new THREE.Vector3(0, 1, 0);

/** Texture coordinates in metres along each face, so bricks are the same size on every wall. */
function addMetreUvs(geometry) {
  const { position, normal } = geometry.attributes;
  const [at, facing, across, along] = [0, 1, 2, 3].map(() => new THREE.Vector3());
  const uvs = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i += 1) {
    at.fromBufferAttribute(position, i);
    facing.fromBufferAttribute(normal, i);
    if (Math.abs(facing.y) > 0.97) {
      across.set(1, 0, 0);
      along.set(0, 0, -1);
    } else {
      across.crossVectors(UP, facing).normalize();
      along.crossVectors(facing, across);
    }
    uvs.set([at.dot(across), at.dot(along)], i * 2);
  }
  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
}

/** One named node of a model. A name ending in _F<level> is a floor: see gltfModel.ts. */
export class Part {
  constructor(name, origin) {
    this.name = name;
    this.origin = origin;
    this.pieces = new Map();
    this.plants = [];
  }

  add(name, geometry, isSmooth = false) {
    for (const attribute of Object.keys(geometry.attributes)) if (attribute !== "position") geometry.deleteAttribute(attribute);
    if (isSmooth) geometry.computeVertexNormals();
    const piece = geometry.index ? geometry.toNonIndexed() : geometry;
    piece.translate(-this.origin.e, 0, this.origin.n);
    if (!isSmooth) piece.computeVertexNormals();
    addMetreUvs(piece);
    this.pieces.set(name, [...(this.pieces.get(name) ?? []), piece]);
  }

  box(name, [e0, e1], [n0, n1], [h0, h1]) {
    this.add(name, new THREE.BoxGeometry(e1 - e0, h1 - h0, n1 - n0).translate((e0 + e1) / 2, (h0 + h1) / 2, -(n0 + n1) / 2));
  }

  /** A flat shape seen from above, pulled up from h0 to h1. */
  prism(name, corners, [h0, h1], holes = []) {
    const shape = new THREE.Shape(corners.map(([e, n]) => new THREE.Vector2(e, n)));
    shape.holes = holes.map((hole) => new THREE.Path(hole.map(([e, n]) => new THREE.Vector2(e, n))));
    this.add(name, new THREE.ExtrudeGeometry(shape, { depth: h1 - h0, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, h0, 0));
  }

  /** A gable: a shape seen from the side ([east or north, height]), pulled along the other direction. */
  gable(name, side, along, [from, to]) {
    const shape = new THREE.Shape(side.map(([a, h]) => new THREE.Vector2(a, h)));
    const solid = new THREE.ExtrudeGeometry(shape, { depth: to - from, bevelEnabled: false });
    this.add(name, along === "north" ? solid.translate(0, 0, -to) : solid.rotateY(Math.PI / 2).translate(from, 0, 0));
  }

  /** A thin sheet through 3D corners, such as a sloping roof. */
  plate(name, corners, thickness = 0.2) {
    let top = corners.map(point);
    const normal = new THREE.Vector3().crossVectors(top[1].clone().sub(top[0]), top[2].clone().sub(top[0]));
    if (normal.y < 0) top = top.reverse();
    const low = top.map((p) => p.clone().setY(p.y - thickness));
    const faces = [];
    for (let i = 1; i < top.length - 1; i += 1) faces.push(top[0], top[i], top[i + 1], low[0], low[i + 1], low[i]);
    top.forEach((p, i) => {
      const j = (i + 1) % top.length;
      faces.push(p, low[i], low[j], p, low[j], top[j]);
    });
    this.add(name, new THREE.BufferGeometry().setFromPoints(faces));
  }

  /** A straight bar between two 3D points. */
  beam(name, from, to, width, height) {
    const [a, b] = [point(from), point(to)];
    const turn = new THREE.Matrix4().lookAt(a, b, new THREE.Vector3(0, 1, 0));
    const middle = a.clone().add(b).multiplyScalar(0.5);
    this.add(name, new THREE.BoxGeometry(width, height, a.distanceTo(b)).applyMatrix4(turn).translate(middle.x, middle.y, middle.z));
  }

  wall(name, a, b, [h0, h1], thickness = 0.3) {
    const h = (h0 + h1) / 2;
    this.beam(name, [a[0], a[1], h], [b[0], b[1], h], thickness, h1 - h0);
  }

  rod(name, from, to, r0, r1 = r0, sides = 10) {
    const [a, b] = [point(from), point(to)];
    const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    const middle = a.clone().add(b).multiplyScalar(0.5);
    this.add(name, new THREE.CylinderGeometry(r1, r0, a.distanceTo(b), sides).applyQuaternion(turn).translate(middle.x, middle.y, middle.z), sides >= 10);
  }

  blob(name, [e, n, h], radius, squash = 1) {
    this.add(name, new THREE.IcosahedronGeometry(radius, 1).scale(1, squash, 1).translate(e, h, -n));
  }

  /** Ground that rises and falls: `heightAt` and `isWanted` are asked about places [east, north]. */
  terrain(name, heightAt, isWanted, [e0, e1], [n0, n1], step) {
    const plane = new THREE.PlaneGeometry(e1 - e0, n1 - n0, Math.round((e1 - e0) / step), Math.round((n1 - n0) / step));
    plane.rotateX(-Math.PI / 2).translate((e0 + e1) / 2, 0, -(n0 + n1) / 2);
    const { position } = plane.attributes;
    for (let i = 0; i < position.count; i += 1) position.setY(i, heightAt([position.getX(i), -position.getZ(i)]));
    const corners = [...plane.index.array];
    const kept = [];
    for (let i = 0; i < corners.length; i += 6) {
      const square = corners.slice(i, i + 6);
      const middle = [0, 2].map((axis) => square.reduce((sum, k) => sum + position.array[k * 3 + axis], 0) / 6);
      if (isWanted([middle[0], -middle[1]])) kept.push(...square);
    }
    plane.setIndex(kept);
    this.add(name, plane, true);
  }

  disc(name, [e, n], radius, [h0, h1]) {
    this.rod(name, [e, n, h0], [e, n, h1], radius, radius, 9);
  }

  /** Marks where the app grows a TREE or a SHRUB: see src/features/map/plants.ts. */
  plant(kind, [e, n, h], size) {
    this.plants.push({ kind, at: [e - this.origin.e, h, this.origin.n - n], size });
  }

  /** Part of a ring. Angles in degrees, anticlockwise from east. */
  sector(name, [e, n], [r0, r1], [from, to], heights) {
    const steps = Math.max(4, Math.round((to - from) / 6));
    const arc = (r) => Array.from({ length: steps + 1 }, (_, i) => {
      const angle = ((from + ((to - from) * i) / steps) * Math.PI) / 180;
      return [e + r * Math.cos(angle), n + r * Math.sin(angle)];
    });
    this.prism(name, [...arc(r1), ...arc(r0).reverse()], heights);
  }

  stairs(name, from, to, width, count) {
    const run = length2d(from, to);
    const side = [-(to[1] - from[1]) / run, (to[0] - from[0]) / run];
    for (let i = 0; i < count; i += 1) {
      const [e, n] = mix(from, to, (i + 0.5) / count);
      const top = from[2] + ((to[2] - from[2]) * (i + 1)) / count;
      const half = width / 2;
      this.wall(name, [e - side[0] * half, n - side[1] * half], [e + side[0] * half, n + side[1] * half], [Math.min(from[2], top - 0.3), top], run / count);
    }
  }

  /**
   * A flight of steps from `from` to `to` ([east, north, height]) on a sloping soffit `thickness` thick, so a flight
   * can run under another: one piece, so it stays light.
   */
  flight(name, from, to, width, count, thickness = 0.25) {
    const run = length2d(from, to);
    const profile = [[0, from[2] - thickness]];
    for (let i = 0; i < count; i += 1) {
      const h = from[2] + ((to[2] - from[2]) * (i + 1)) / count;
      profile.push([(run * i) / count, h], [(run * (i + 1)) / count, h]);
    }
    profile.push([run, to[2] - thickness]);
    const shape = new THREE.Shape(profile.map(([s, h]) => new THREE.Vector2(s, h)));
    const solid = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false }).translate(0, 0, -width / 2);
    const along = new THREE.Vector3(to[0] - from[0], 0, -(to[1] - from[1])).normalize();
    const side = new THREE.Vector3().crossVectors(along, UP);
    this.add(name, solid.applyMatrix4(new THREE.Matrix4().makeBasis(along, UP, side).setPosition(from[0], 0, -from[1])));
  }

  group() {
    const group = new THREE.Group();
    group.name = this.name;
    for (const [name, pieces] of this.pieces) {
      const merged = mergeGeometries(pieces);
      if (!TEXTURED.has(name)) merged.deleteAttribute("uv");
      const mesh = new THREE.Mesh(mergeVertices(merged), material(name));
      mesh.name = `${this.name}_${name}`;
      group.add(mesh);
    }
    this.plants.forEach(({ kind, at, size }, i) => {
      const marker = new THREE.Object3D();
      marker.name = `${kind}_${this.name}_${i}`;
      marker.position.set(...at);
      marker.scale.setScalar(size);
      group.add(marker);
    });
    return group;
  }
}

// GLTFExporter is written for browsers; this is all it needs of one.
globalThis.FileReader ??= class {
  readAsArrayBuffer(blob) {
    void blob.arrayBuffer().then((buffer) => {
      this.result = buffer;
      this.onloadend?.();
    });
  }
};

export async function saveModel(parts, path) {
  const scene = new THREE.Scene();
  for (const part of parts) scene.add(part.group());
  const buffer = await new GLTFExporter().parseAsync(scene, { binary: true });
  writeFileSync(path, Buffer.from(buffer));
  return buffer.byteLength;
}
