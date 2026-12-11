/** Trees and potted plants. A model marks where they stand with empty nodes named TREE_… and SHRUB_…. */
import type { Material, Object3D } from "three";
import { BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute, InstancedMesh, Object3D as Node, Vector3 } from "three";

import { seeded } from "./paintedTextures";

const MARKER = /^(TREE|SHRUB)_/;
type Kind = "TREE" | "SHRUB";

type Crown = { cards: number; size: number; middle: number; width: number; height: number; lobes: number };
const CROWNS: Record<Kind, Crown> = {
  TREE: { cards: 230, size: 0.2, middle: 0.66, width: 0.3, height: 0.27, lobes: 6 },
  SHRUB: { cards: 60, size: 0.75, middle: 0.75, width: 0.75, height: 0.75, lobes: 1 },
};

/** A crown of crossed cards, each carrying a clump of leaves. Lit as a ball, so it looks soft. */
function crownGeometry({ cards, size, middle, width, height, lobes }: Crown): BufferGeometry {
  const random = seeded(3);
  const centre = new Vector3(0, middle * 0.8, 0);
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  for (let i = 0; i < cards; i += 1) {
    const turn = ((i % lobes) / lobes) * Math.PI * 2;
    const spread = lobes > 1 ? width * 0.55 : 0;
    const out = new Vector3(random() - 0.5, random() - 0.4, random() - 0.5).normalize().multiplyScalar(0.55 + random() * 0.45);
    const lobe = lobes > 1 ? 0.62 : 1;
    const at = new Vector3(Math.cos(turn) * spread + out.x * width * lobe, middle + ((i % 3) - 1) * height * 0.3 * (lobes > 1 ? 1 : 0) + out.y * height * lobe, Math.sin(turn) * spread + out.z * width * lobe);
    const right = new Vector3(random() - 0.5, random() - 0.5, random() - 0.5).normalize();
    const up = new Vector3(random() - 0.5, random() - 0.5, random() - 0.5).cross(right).normalize();
    const half = (size * (0.8 + random() * 0.5)) / 2;
    const corner = (u: number, v: number) => at.clone().addScaledVector(right, u * half).addScaledVector(up, v * half);
    const normal = at.clone().sub(centre).normalize();
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]] as const) {
      positions.push(...corner(u, v).toArray());
      normals.push(...normal.toArray());
      uvs.push((u + 1) / 2, (v + 1) / 2);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  return geometry;
}

const crowns = new Map<Kind, BufferGeometry>();
let trunk: BufferGeometry | null = null;

function crownOf(kind: Kind): BufferGeometry {
  const made = crowns.get(kind) ?? crownGeometry(CROWNS[kind]);
  crowns.set(kind, made);
  return made;
}

function copies(geometry: BufferGeometry, material: Material, places: readonly Object3D[], isLeafy: boolean): InstancedMesh {
  const mesh = new InstancedMesh(geometry, material, places.length);
  const stand = new Node();
  const color = new Color();
  places.forEach((place, i) => {
    stand.position.copy(place.position);
    stand.rotation.y = i * 2.4;
    stand.scale.copy(place.scale);
    stand.updateMatrix();
    mesh.setMatrixAt(i, stand.matrix);
    if (isLeafy) mesh.setColorAt(i, color.setHSL(0.22 + (i % 7) * 0.012, 0.35, 0.8 + (i % 5) * 0.04));
  });
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export function growPlants(model: Object3D, leaves: Material, bark: Material): void {
  const places = new Map<Object3D, Record<Kind, Object3D[]>>();
  model.traverse((node) => {
    const kind = MARKER.exec(node.name)?.[1] as Kind | undefined;
    if (!kind || !node.parent) return;
    const here = places.get(node.parent) ?? { TREE: [], SHRUB: [] };
    here[kind].push(node);
    places.set(node.parent, here);
  });
  trunk ??= new CylinderGeometry(0.018, 0.034, 0.62, 7).translate(0, 0.31, 0);
  for (const [parent, here] of places) {
    if (here.TREE.length > 0) parent.add(copies(crownOf("TREE"), leaves, here.TREE, true), copies(trunk, bark, here.TREE, false));
    if (here.SHRUB.length > 0) parent.add(copies(crownOf("SHRUB"), leaves, here.SHRUB, true));
  }
}
