/** The 3D campus: one lazily loaded chunk with three.js, so list view never pays for it. */
import { Grid } from "@react-three/drei";
import { Canvas } from "@react-three/fiber";
import type { RefObject } from "react";
import { Suspense, useCallback, useMemo, useRef } from "react";

import type { Building, Campus, Floor, Room, RoomStatus } from "../../api/types";
import { ErrorBoundary } from "../../components/ErrorBoundary";
import type { FlightRequest, TurnRequest, ZoomRequest } from "./CameraRig";
import { CameraRig } from "./CameraRig";
import type { CameraFrame } from "./cameraMath";
import { campusFrame, fitFrame, floorFrame, FOV_DEGREES } from "./cameraMath";
import { Daylight } from "./Daylight";
import { GltfBuilding } from "./GltfBuilding";
import type { RoomLabel } from "./labelPlacement";
import { sceneLabels } from "./labelPlacement";
import type { BuildingMode } from "./ProceduralBuilding";
import { ProceduralBuilding } from "./ProceduralBuilding";
import type { LabelElements } from "./SceneLabels";
import { LabelLayer, LabelProjector } from "./SceneLabels";
import { SiteModel } from "./SiteModel";
import type { Vec3 } from "./sceneMath";
import { footprintOf } from "./sceneMath";
import { useContextLoss } from "./useContextLoss";
import type { WalkScene } from "./WalkRig";
import { WalkRig } from "./WalkRig";

const DEFAULT_VIEW: Vec3 = [0.8, 0.85, 0.9];
const FLAT_VIEW: Vec3 = [0, 1, 0.02]; // straight down, north up
const FLAT_VIEW_PORTRAIT: Vec3 = [0.02, 1, 0]; // the long side of the campus runs up the screen

const SPOT_METRES = 8; // ground kept in view around a photo spot

type Props = {
  campus: Campus;
  statuses: ReadonlyMap<number, RoomStatus>;
  buildingId: number | null;
  floorId: number | null;
  roomId: number | null;
  cameraNonce: number;
  zoom: ZoomRequest;
  flight: FlightRequest;
  turn: TurnRequest;
  isFlat: boolean;
  /** Someone walking on the campus. Null on the map. */
  walk: WalkScene | null;
  /** The compass on the page, turned with the map. */
  needle: RefObject<HTMLElement | null>;
  onPhoto: (stop: number) => void;
  onSelectBuilding: (building: Building) => void;
  onSelectRoom: (room: Room, floor: Floor) => void;
  onClearRoom: () => void;
  /** The browser took the GPU context away and did not give it back. */
  onContextLost: () => void;
};

/** Only for the first frame, before the canvas knows its own size. */
const OPENING_SIZE = { width: 1280, height: 720 };
const NOTHING_COVERED = { top: 0, right: 0, bottom: 0, left: 0 };

function ContextLossWatcher({ onLost }: { onLost: () => void }) {
  useContextLoss(onLost);
  return null;
}

function useCameraFrame({ buildings, site }: Campus, buildingId: number | null, floorId: number | null, isFlat: boolean, nonce: number) {
  // nonce: "reset view" must move the camera back even when nothing else changed.
  return useCallback(
    (isPortrait: boolean): CameraFrame => {
      const index = buildings.findIndex((b) => b.id === buildingId);
      const building = buildings[index];
      if (building) {
        const level = building.floors.find((f) => f.id === floorId)?.level ?? 0;
        const frame = floorFrame(footprintOf(building, index), level, isPortrait);
        return isFlat ? { ...frame, direction: isPortrait ? FLAT_VIEW_PORTRAIT : FLAT_VIEW } : frame;
      }
      const tallest = Math.max(1, ...buildings.map((b) => b.floors.length));
      const footprints = buildings.map(footprintOf);
      if (!isFlat) return campusFrame(footprints, tallest, site?.view ?? undefined);
      // The flat map also shows the grounds: every photo spot has to be on it.
      const spots = (site?.tour ?? []).map(({ x, z }) => ({ x, z, w: SPOT_METRES, d: SPOT_METRES, rotation: 0 }));
      return campusFrame([...footprints, ...spots], tallest, isPortrait ? FLAT_VIEW_PORTRAIT : FLAT_VIEW);
    },
    [buildings, site, buildingId, floorId, isFlat, nonce],
  );
}

/** While walking, a tap on a wall does nothing. */
const stayPut = () => undefined;

/** The middle of the buildings on the ground: [x, z]. */
function middleOf(buildings: readonly Building[]): [number, number] {
  const places = buildings.map(footprintOf);
  const mean = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
  return [mean(places.map((p) => p.x)), mean(places.map((p) => p.z))];
}

export default function CampusScene({
  campus,
  statuses,
  buildingId,
  floorId,
  roomId,
  cameraNonce,
  zoom,
  flight,
  turn,
  isFlat,
  walk,
  needle,
  onPhoto,
  onSelectBuilding,
  onSelectRoom,
  onClearRoom,
  onContextLost,
}: Props) {
  const { buildings, site } = campus;
  const isWalking = walk !== null;
  const frameFor = useCameraFrame(campus, buildingId, floorId, isFlat, cameraNonce);
  const labels = useMemo(
    () => (isWalking ? [] : sceneLabels({ buildings, landmarks: site?.landmarks, tour: site?.tour, statuses, buildingId, floorId, roomId })),
    [isWalking, buildings, site, statuses, buildingId, floorId, roomId],
  );
  // Keyed by room, not by label: a status refresh rebuilds labels and must not move the camera.
  const roomAnchor = useMemo(() => {
    const selected = sceneLabels({ buildings, statuses: new Map(), buildingId, floorId, roomId }).find(
      (l) => l.kind === "room" && l.isSelected,
    );
    return selected?.position ?? null;
  }, [buildings, buildingId, floorId, roomId]);
  const elements = useRef<LabelElements>(new Map()).current;

  const modeOf = (building: Building): BuildingMode => {
    if (buildingId === null) return "overview";
    return building.id === buildingId ? "focused" : "dimmed";
  };
  const selectBuildingById = (id: number) => {
    const building = buildings.find((b) => b.id === id);
    if (building) onSelectBuilding(building);
  };
  const selectRoomLabel = (label: RoomLabel) => {
    const floor = buildings.find((b) => b.id === label.buildingId)?.floors.find((f) => f.id === label.floorId);
    const room = floor?.rooms.find((r) => r.id === label.roomId);
    if (floor && room) onSelectRoom(room, floor);
  };

  return (
    <div className="relative h-full w-full">
      {/* flat: no tone mapping, so a room has the same colour here as in the key and the list. */}
      <Canvas
        flat
        shadows
        frameloop="demand"
        dpr={[1, 1.75]}
        camera={{ fov: FOV_DEGREES, near: 0.5, far: 3000, position: fitFrame(frameFor(false), OPENING_SIZE, NOTHING_COVERED).position }}
        onPointerMissed={onClearRoom}
        aria-hidden="true"
      >
        <color attach="background" args={["#efebe2"]} />
        {site ? (
          <Daylight middle={middleOf(buildings)} />
        ) : (
          <>
            <hemisphereLight args={["#ffffff", "#cfc6b4", 1.9]} />
            <directionalLight position={[60, 140, 50]} intensity={1.5} />
          </>
        )}
        {/* A campus with its own ground needs no drawing-board grid. */}
        {!site && (
          <Grid
            args={[600, 600]}
            position={[0, -0.01, 0]}
            cellSize={5}
            cellThickness={0.5}
            cellColor="#ddd6c7"
            sectionSize={25}
            sectionThickness={1}
            sectionColor="#cfc8b8"
            fadeDistance={420}
            infiniteGrid
          />
        )}
        {site && (
          <ErrorBoundary key={site.model_url} fallback={null}>
            <Suspense fallback={null}>
              <SiteModel url={site.model_url} hasOpenBuilding={buildingId !== null} />
            </Suspense>
          </ErrorBoundary>
        )}
        {buildings.map((building, index) => {
          const shared = {
            building,
            index,
            mode: modeOf(building),
            statuses,
            floorId: building.id === buildingId ? floorId : null,
            roomId,
            onSelectBuilding: isWalking ? stayPut : onSelectBuilding,
            onSelectRoom,
          };
          const procedural = <ProceduralBuilding {...shared} />;
          if (!building.model_url) return <group key={building.id}>{procedural}</group>;
          return (
            <ErrorBoundary key={building.id} fallback={procedural}>
              <Suspense fallback={site ? null : procedural}>
                <GltfBuilding {...shared} />
              </Suspense>
            </ErrorBoundary>
          );
        })}
        <CameraRig frameFor={frameFor} hasBuilding={buildingId !== null} hasRoom={roomId !== null} roomAnchor={roomAnchor} zoom={zoom} flight={flight} turn={turn} view={isFlat ? FLAT_VIEW : (site?.view ?? DEFAULT_VIEW)} isFlat={isFlat} isAway={isWalking} needle={needle} />
        {walk && <WalkRig {...walk} />}
        <LabelProjector labels={labels} elements={elements} />
        <ContextLossWatcher onLost={onContextLost} />
      </Canvas>
      <LabelLayer labels={labels} elements={elements} onBuilding={selectBuildingById} onRoom={selectRoomLabel} onPhoto={onPhoto} />
    </div>
  );
}
