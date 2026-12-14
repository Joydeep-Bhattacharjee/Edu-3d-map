/**
 * Which labels the 3D map shows, and where (PRD F1). Labels are plain DOM drawn over
 * the canvas, so they stay sharp, readable by screen readers and reachable by Tab.
 */
import type { Building, Landmark, Room, RoomStatus, TourStop } from "../../api/types";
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
  name: string;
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

/** A place with a name and nothing to open, such as the main gate. */
export type LandmarkLabel = { kind: "landmark"; id: string; position: Vec3; name: string };

/** A place with photos, which a press opens. */
export type PhotoLabel = { kind: "photo"; id: string; position: Vec3; name: string; stop: number; photos: number };

export type SceneLabel = BuildingLabel | RoomLabel | LandmarkLabel | PhotoLabel;

export type LabelView = {
  buildings: readonly Building[];
  landmarks?: readonly Landmark[];
  tour?: readonly TourStop[];
  statuses: ReadonlyMap<number, RoomStatus>;
  buildingId: number | null;
  floorId: number | null;
  roomId: number | null;
};

/** Free and probably-free rooms, counted apart: the two must never be added up as "free". Null when no room has a status. */
export function countFree(rooms: readonly Room[], statuses: ReadonlyMap<number, RoomStatus>): FreeCounts | null {
  const states = rooms.flatMap((r) => statuses.get(r.id)?.state ?? []);
  if (states.every((s) => s === "unknown")) return null; // none listed, or nothing known about any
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
    position: toWorld(footprintOf(building, index), [0, floorY(building.floors.length) + (building.footprint?.base ?? 0) + ROOF_GAP, 0]),
    code: building.code,
    name: building.name,
    isPlaceholder: building.is_placeholder,
    counts: freeRoomsIn(building, statuses),
  }));
}

/** The whole campus. A name is said once: a place with photos stands for a landmark, or a building without rooms, of the same name. */
function campusLabels(view: LabelView): SceneLabel[] {
  const landmarks = landmarkLabels(view);
  // The place itself, not the spot its photos were taken from.
  const photos = photoLabels(view).map((p) => ({ ...p, position: landmarks.find((l) => l.name === p.name)?.position ?? p.position }));
  const taken = new Set(photos.map((p) => p.name));
  const withoutRooms = new Set(view.buildings.filter((b) => b.floors.every((f) => f.rooms.length === 0)).map((b) => b.id));
  return [
    ...photos,
    ...landmarks.filter((l) => !taken.has(l.name)),
    ...buildingLabels(view).filter((b) => !(taken.has(b.name) && withoutRooms.has(b.buildingId))),
  ];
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

function landmarkLabels({ landmarks = [] }: LabelView): LandmarkLabel[] {
  return landmarks.map(({ name, x, y, z }) => ({ kind: "landmark", id: `l${name}`, position: [x, y, z], name }));
}

/** Every spot on the campus view; in an open building, the ones on the chosen floor. */
function photoLabels({ tour = [], buildings, buildingId, floorId }: LabelView): PhotoLabel[] {
  const building = buildings.find((b) => b.id === buildingId);
  const level = building?.floors.find((f) => f.id === floorId)?.level ?? 0;
  return tour.flatMap(({ name, x, y, z, photos, ...spot }, stop): PhotoLabel[] => {
    if (building && (spot.building !== building.code || spot.level !== level)) return [];
    return [{ kind: "photo", id: `p${stop}`, position: [x, y, z], name, stop, photos: photos.length }];
  });
}

export function sceneLabels(view: LabelView): SceneLabel[] {
  if (view.buildingId === null) return campusLabels(view);
  const index = view.buildings.findIndex((b) => b.id === view.buildingId);
  const building = view.buildings[index];
  return building ? [...photoLabels(view), ...roomLabels(view, building, index)] : buildingLabels(view);
}

const RANK: Record<SceneLabel["kind"], number> = { room: 0, building: 0, photo: 1, landmark: 2 };

/** Which labels get their space on the screen first. */
export function byImportance(labels: readonly SceneLabel[]): SceneLabel[] {
  const photos = (label: SceneLabel) => (label.kind === "photo" ? label.photos : 0);
  return [...labels].sort((a, b) => RANK[a.kind] - RANK[b.kind] || photos(b) - photos(a));
}

/** A label on the screen, in pixels: the middle of its lower edge, and its size. */
export type LabelBox = { id: string; x: number; y: number; width: number; height: number; isFixed: boolean };

function overlap(a: LabelBox, b: LabelBox): boolean {
  return Math.abs(a.x - b.x) * 2 < a.width + b.width && a.y - a.height < b.y && b.y - b.height < a.y;
}

/** Where a name may go when its own spot is taken, nearest first: across and down, in its own widths and heights. */
const NUDGES = [[0, 0], [0, 1], [0, -1], [0, 2], [0, -2], [0.6, 0], [-0.6, 0]] as const;

/** The labels to show, so that none covers another or is cut off at the side. The first ones choose first, and fixed ones never move. */
export function uncrowded(boxes: readonly LabelBox[], screenWidth?: number): LabelBox[] {
  const isWhole = ({ x, width }: LabelBox) => screenWidth === undefined || Math.abs(x - screenWidth / 2) + width / 2 <= screenWidth / 2;
  return boxes.reduce<LabelBox[]>((shown, box) => {
    const spots = NUDGES.map(([across, down]) => ({ ...box, x: box.x + across * box.width, y: box.y + down * box.height }));
    const spot = box.isFixed ? box : spots.find((s) => isWhole(s) && !shown.some((other) => overlap(other, s)));
    return spot ? [...shown, spot] : shown;
  }, []);
}
