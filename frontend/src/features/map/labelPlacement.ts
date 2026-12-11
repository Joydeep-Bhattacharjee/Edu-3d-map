/**
 * Which labels the 3D map shows, and where (PRD F1). Labels are plain DOM drawn over
 * the canvas, so they stay sharp, readable by screen readers and reachable by Tab.
 */
import type { Building, Room, RoomStatus } from "../../api/types";
import type { DisplayState } from "../../lib/status";
import { displayState } from "../../lib/status";
import type { Vec3 } from "./sceneMath";
import { floorY, footprintOf, layoutOf, roomPlacement, toWorld } from "./sceneMath";

const ROOF_GAP = 2.2;
const ROOM_LABEL_GAP = 0.5;
export const SELECTED_LIFT = 0.35;

export type FreeCounts = { free: number; probably: number };

export type BuildingLabel = {
  kind: "building";
  id: string;
  buildingId: number;
  position: Vec3;
  code: string;
  isPlaceholder: boolean;
  /** null until the first status answer arrives: "0 free" would be a claim. */
  counts: FreeCounts | null;
};

export type RoomLabel = {
  kind: "room";
  id: string;
  buildingId: number;
  floorId: number;
  roomId: number;
  position: Vec3;
  code: string;
  state: DisplayState;
  isSelected: boolean;
};

export type SceneLabel = BuildingLabel | RoomLabel;

export type LabelView = {
  buildings: readonly Building[];
  statuses: ReadonlyMap<number, RoomStatus>;
  buildingId: number | null;
  floorId: number | null;
  roomId: number | null;
};

/** Free and probably-free rooms, counted apart: the two must never be added up as "free". */
export function countFree(rooms: readonly Room[], statuses: ReadonlyMap<number, RoomStatus>): FreeCounts | null {
  const states = rooms.flatMap((r) => statuses.get(r.id)?.state ?? []);
  if (states.length === 0 && rooms.length > 0) return null;
  return {
    free: states.filter((s) => s === "free").length,
    probably: states.filter((s) => s === "probably_free").length,
  };
}

export function freeRoomsIn(building: Building, statuses: ReadonlyMap<number, RoomStatus>): FreeCounts | null {
  return countFree(building.floors.flatMap((f) => f.rooms), statuses);
}

function buildingLabels({ buildings, statuses }: LabelView): BuildingLabel[] {
  return buildings.map((building, index) => ({
    kind: "building",
    id: `b${building.id}`,
    buildingId: building.id,
    position: toWorld(footprintOf(building, index), [0, floorY(building.floors.length) + ROOF_GAP, 0]),
    code: building.code,
    isPlaceholder: building.is_placeholder,
    counts: freeRoomsIn(building, statuses),
  }));
}

/** Room labels need a known position: the generated layout, or an explicit one for modelled buildings. */
function roomLabels(view: LabelView, building: Building, index: number): RoomLabel[] {
  const floor = building.floors.find((f) => f.id === view.floorId) ?? building.floors.find((f) => f.level === 0) ?? building.floors[0];
  if (!floor) return [];
  const fp = footprintOf(building, index);
  const isModelled = Boolean(building.model_url);
  return floor.rooms.flatMap((room, i): RoomLabel[] => {
    if (isModelled && !room.layout) return [];
    const { position, size } = roomPlacement(layoutOf(room, i, floor.rooms.length, fp), floor.level);
    const isSelected = room.id === view.roomId;
    const lift = size[1] / 2 + ROOM_LABEL_GAP + (isSelected ? SELECTED_LIFT : 0);
    return [
      {
        kind: "room",
        id: `r${room.id}`,
        buildingId: building.id,
        floorId: floor.id,
        roomId: room.id,
        position: toWorld(fp, [position[0], position[1] + lift, position[2]]),
        code: room.code,
        state: displayState(view.statuses.get(room.id)),
        isSelected,
      },
    ];
  });
}

export function sceneLabels(view: LabelView): SceneLabel[] {
  if (view.buildingId === null) return buildingLabels(view);
  const index = view.buildings.findIndex((b) => b.id === view.buildingId);
  const building = view.buildings[index];
  return building ? roomLabels(view, building, index) : buildingLabels(view);
}
