/**
 * Painting a Blender model with room status (PRD 8). Plain three.js, so it is tested without a canvas.
 *
 * Naming contract with the modeller:
 *   room:  an object named room.mesh_name, e.g. MAIN_AB1_F3_R301. Blender exports an object with
 *          several materials as a group of meshes, so everything below the named object is the room.
 *   floor: an object whose name ends in _F<level>, e.g. MAIN_AB1_F3
 */
import type { Material, Object3D } from "three";
import { Mesh, MeshStandardMaterial } from "three";

import type { Building, Floor, Room, RoomStatus } from "../../api/types";
import { STATUS_META, displayState } from "../../lib/status";
import type { BuildingMode } from "./ProceduralBuilding";

export type RoomRef = { room: Room; floor: Floor };
export type RoomsByMesh = ReadonlyMap<string, RoomRef>;

export type ModelView = {
  mode: BuildingMode;
  statuses: ReadonlyMap<number, RoomStatus>;
  roomId: number | null;
  selectedLevel: number | null;
};

const FLOOR_SUFFIX = /_F(-?\d+)$/;
const DIMMED_OPACITY = 0.35;

export function roomsByMesh(building: Building): RoomsByMesh {
  return new Map(building.floors.flatMap((floor) => floor.rooms.map((room) => [room.mesh_name, { room, floor }] as const)));
}

/** The room an object belongs to: itself or its closest named ancestor. */
export function findRoom(object: Object3D | null, byMesh: RoomsByMesh): RoomRef | null {
  for (let node = object; node; node = node.parent) {
    const hit = byMesh.get(node.name);
    if (hit) return hit;
  }
  return null;
}

function statusMaterial(ref: RoomRef, view: ModelView): MeshStandardMaterial {
  const color = STATUS_META[displayState(view.statuses.get(ref.room.id))].scene;
  const isDimmed = view.mode === "dimmed";
  return new MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: ref.room.id === view.roomId ? 0.35 : 0,
    transparent: isDimmed,
    opacity: isDimmed ? DIMMED_OPACITY : 1,
  });
}

function dimmedCopy(material: Material): Material {
  const copy = material.clone();
  copy.transparent = true;
  copy.opacity = material.opacity * DIMMED_OPACITY;
  return copy;
}

/**
 * Colour rooms by status, show only the chosen floor, fade buildings out of focus.
 * Returns a function that puts the model's own materials back and frees the ones made here.
 */
export function paintModel(model: Object3D, byMesh: RoomsByMesh, view: ModelView): () => void {
  const undo: (() => void)[] = [];
  model.traverse((node) => {
    const floorMatch = FLOOR_SUFFIX.exec(node.name);
    if (floorMatch && !byMesh.has(node.name)) {
      node.visible = view.mode !== "focused" || view.selectedLevel === null || Number(floorMatch[1]) === view.selectedLevel;
    }
    if (!(node instanceof Mesh)) return;
    const original = node.material as Material | Material[];
    const ref = findRoom(node, byMesh);
    let painted: Material | Material[];
    if (ref) painted = statusMaterial(ref, view);
    else if (view.mode === "dimmed") painted = Array.isArray(original) ? original.map(dimmedCopy) : dimmedCopy(original);
    else return;
    node.material = painted;
    undo.push(() => {
      node.material = original;
      for (const material of [painted].flat()) material.dispose();
    });
  });
  return () => undo.forEach((step) => step());
}
