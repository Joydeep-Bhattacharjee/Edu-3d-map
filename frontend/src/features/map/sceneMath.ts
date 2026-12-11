/** Pure geometry for the low-poly campus (PRD 10). Units are metres; y is up. */
import type { Building, Footprint, Room, RoomLayout } from "../../api/types";

export const FLOOR_HEIGHT = 3.4;
export const SLAB = 0.25;
export const ROOM_HEIGHT = 2.6;

export type Vec3 = [number, number, number];

const DRAG_PX = 6;

/** Turning the map ends with a click event too. `delta` is how far the pointer moved, in pixels. */
export function isDrag({ delta }: { delta: number }): boolean {
  return delta > DRAG_PX;
}

export function floorY(level: number): number {
  return level * FLOOR_HEIGHT;
}

export function rotationRadians(footprint: Footprint): number {
  return ((footprint.rotation ?? 0) * Math.PI) / 180;
}

/** Buildings without a surveyed footprint are laid out in a row so they never overlap. */
export function footprintOf(building: Building, index: number): Footprint {
  if (building.footprint) return building.footprint;
  return { x: index * 50, z: 0, w: 40, d: 18, rotation: 0 };
}

/** Rooms without a layout get a simple grid inside the footprint. */
export function layoutOf(room: Room, indexOnFloor: number, roomsOnFloor: number, footprint: Footprint): RoomLayout {
  if (room.layout) return room.layout;
  const perRow = Math.max(1, Math.ceil(roomsOnFloor / 2));
  const width = footprint.w / perRow;
  const row = Math.floor(indexOnFloor / perRow);
  const column = indexOnFloor % perRow;
  const depth = footprint.d / 2 - 1;
  return {
    x: -footprint.w / 2 + width * (column + 0.5),
    z: row === 0 ? -footprint.d / 4 : footprint.d / 4,
    w: width - 0.4,
    d: depth,
  };
}

export function roomPlacement(layout: RoomLayout, level: number): { position: Vec3; size: Vec3 } {
  return {
    position: [layout.x, floorY(level) + SLAB + ROOM_HEIGHT / 2, layout.z],
    size: [layout.w, ROOM_HEIGHT, layout.d],
  };
}

export interface FacadeWindow {
  roomId: number;
  position: Vec3;
  size: Vec3;
}

const WINDOW_HEIGHT = 1.5;
const WINDOW_DEPTH = 0.3;
const WINDOW_SHARE = 0.72; // of the room's width

/** One window per room on the nearest long wall, so a whole building shows its status at a glance. */
export function facadeWindows(building: Building, fp: Footprint): FacadeWindow[] {
  return building.floors.flatMap((floor) =>
    floor.rooms.map((room, i) => {
      const layout = layoutOf(room, i, floor.rooms.length, fp);
      const wall = layout.z < 0 ? -fp.d / 2 : fp.d / 2;
      return {
        roomId: room.id,
        position: [layout.x, floorY(floor.level) + FLOOR_HEIGHT / 2, wall] as Vec3,
        size: [layout.w * WINDOW_SHARE, WINDOW_HEIGHT, WINDOW_DEPTH] as Vec3,
      };
    }),
  );
}

/** Half-extent of a rotated rectangle along x and z. */
export function halfExtents(fp: Footprint): [number, number] {
  const angle = rotationRadians(fp);
  const cos = Math.abs(Math.cos(angle));
  const sin = Math.abs(Math.sin(angle));
  return [(fp.w * cos + fp.d * sin) / 2, (fp.w * sin + fp.d * cos) / 2];
}

/** Local point in a building group (offset + rotation about y) to world space, like three.js does. */
export function toWorld(fp: Footprint, local: Vec3): Vec3 {
  const angle = rotationRadians(fp);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const [x, y, z] = local;
  return [fp.x + x * cos + z * sin, y, fp.z - x * sin + z * cos];
}
