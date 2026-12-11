/** The 3D campus: one lazily loaded chunk with three.js, so list view never pays for it. */
import { CameraControls, Grid } from "@react-three/drei";
import { Canvas, useThree } from "@react-three/fiber";
import type { ComponentRef } from "react";
import { Suspense, useCallback, useEffect, useMemo, useRef } from "react";
import { Vector3 } from "three";

import type { Building, Campus, Floor, Room, RoomStatus } from "../../api/types";
import { ErrorBoundary } from "../../components/ErrorBoundary";
import { prefersReducedMotion } from "../../lib/motion";
import type { CameraFrame } from "./cameraMath";
import { campusFrame, fitFrame, floorFrame, focalShift, FOV_DEGREES, isPhoneSize, mapInsets } from "./cameraMath";
import { GltfBuilding } from "./GltfBuilding";
import type { RoomLabel } from "./labelPlacement";
import { sceneLabels } from "./labelPlacement";
import type { BuildingMode } from "./ProceduralBuilding";
import { ProceduralBuilding } from "./ProceduralBuilding";
import type { LabelElements } from "./SceneLabels";
import { LabelLayer, LabelProjector } from "./SceneLabels";
import type { Vec3 } from "./sceneMath";
import { footprintOf } from "./sceneMath";
import { useContextLoss } from "./useContextLoss";

type Props = {
  campus: Campus;
  statuses: ReadonlyMap<number, RoomStatus>;
  buildingId: number | null;
  floorId: number | null;
  roomId: number | null;
  cameraNonce: number;
  onSelectBuilding: (building: Building) => void;
  onSelectRoom: (room: Room, floor: Floor) => void;
  onClearRoom: () => void;
  /** The browser took the GPU context away and did not give it back. */
  onContextLost: () => void;
};

/** Only for the first frame, before the canvas knows its own size. */
const OPENING_SIZE = { width: 1280, height: 720 };
const NOTHING_COVERED = { top: 0, right: 0, bottom: 0, left: 0 };

type CameraRigProps = {
  frameFor: (isPortrait: boolean) => CameraFrame;
  hasBuilding: boolean;
  hasRoom: boolean;
  /** Where the selected room is. A modelled room without a layout has no known position. */
  roomAnchor: Vec3 | null;
};

/**
 * Moves the camera when the view to fit changes, or when the screen turns between portrait and
 * landscape. Plain resizes (a phone keyboard opening, a window drag) keep the user's view.
 * Opening a room panel only shifts the view, so the room stays in the part still visible.
 */
function CameraRig({ frameFor, hasBuilding, hasRoom, roomAnchor }: CameraRigProps) {
  const controls = useRef<ComponentRef<typeof CameraControls>>(null);
  const getState = useThree((s) => s.get);
  const isPortrait = useThree((s) => s.size.width < s.size.height);
  const frame = useMemo(() => frameFor(isPortrait), [frameFor, isPortrait]);

  useEffect(() => {
    const { size } = getState();
    const { position, target } = fitFrame(frame, size, mapInsets(size, { hasBuilding, hasRoom: false }));
    void controls.current?.setLookAt(...position, ...target, !prefersReducedMotion());
  }, [frame, hasBuilding, getState]);

  useEffect(() => {
    const rig = controls.current;
    if (!rig) return;
    const { size } = getState();
    const isAnimated = !prefersReducedMotion();
    // The sheet leaves a phone little room: centre the chosen room itself, not its floor.
    if (roomAnchor && isPhoneSize(size)) void rig.moveTo(...roomAnchor, isAnimated);
    const distance = rig.getPosition(new Vector3(), true).distanceTo(rig.getTarget(new Vector3(), true));
    const insets = mapInsets(size, { hasBuilding, hasRoom });
    const [x, y] = focalShift(size, insets, distance);
    void rig.setFocalOffset(x, y, 0, isAnimated);
  }, [frame, hasBuilding, hasRoom, roomAnchor, getState]);

  return <CameraControls ref={controls} makeDefault minDistance={6} maxDistance={600} maxPolarAngle={Math.PI * 0.46} dollySpeed={0.6} />;
}

function ContextLossWatcher({ onLost }: { onLost: () => void }) {
  useContextLoss(onLost);
  return null;
}

function useCameraFrame(buildings: readonly Building[], buildingId: number | null, floorId: number | null, nonce: number) {
  // nonce: "reset view" must move the camera back even when nothing else changed.
  return useCallback(
    (isPortrait: boolean): CameraFrame => {
      const index = buildings.findIndex((b) => b.id === buildingId);
      const building = buildings[index];
      if (building) {
        const level = building.floors.find((f) => f.id === floorId)?.level ?? 0;
        return floorFrame(footprintOf(building, index), level, isPortrait);
      }
      const tallest = Math.max(1, ...buildings.map((b) => b.floors.length));
      return campusFrame(buildings.map(footprintOf), tallest);
    },
    [buildings, buildingId, floorId, nonce],
  );
}

export default function CampusScene({
  campus,
  statuses,
  buildingId,
  floorId,
  roomId,
  cameraNonce,
  onSelectBuilding,
  onSelectRoom,
  onClearRoom,
  onContextLost,
}: Props) {
  const buildings = campus.buildings;
  const frameFor = useCameraFrame(buildings, buildingId, floorId, cameraNonce);
  const labels = useMemo(
    () => sceneLabels({ buildings, statuses, buildingId, floorId, roomId }),
    [buildings, statuses, buildingId, floorId, roomId],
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
        frameloop="demand"
        dpr={[1, 1.75]}
        camera={{ fov: FOV_DEGREES, near: 0.5, far: 3000, position: fitFrame(frameFor(false), OPENING_SIZE, NOTHING_COVERED).position }}
        onPointerMissed={onClearRoom}
        aria-hidden="true"
      >
        <color attach="background" args={["#efebe2"]} />
        <hemisphereLight args={["#ffffff", "#cfc6b4", 1.9]} />
        <directionalLight position={[60, 140, 50]} intensity={1.5} />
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
        {buildings.map((building, index) => {
          const shared = {
            building,
            index,
            mode: modeOf(building),
            statuses,
            floorId: building.id === buildingId ? floorId : null,
            roomId,
            onSelectBuilding,
            onSelectRoom,
          };
          const procedural = <ProceduralBuilding {...shared} />;
          if (!building.model_url) return <group key={building.id}>{procedural}</group>;
          return (
            <ErrorBoundary key={building.id} fallback={procedural}>
              <Suspense fallback={procedural}>
                <GltfBuilding {...shared} />
              </Suspense>
            </ErrorBoundary>
          );
        })}
        <CameraRig frameFor={frameFor} hasBuilding={buildingId !== null} hasRoom={roomId !== null} roomAnchor={roomAnchor} />
        <LabelProjector labels={labels} elements={elements} />
        <ContextLossWatcher onLost={onContextLost} />
      </Canvas>
      <LabelLayer labels={labels} elements={elements} onBuilding={selectBuildingById} onRoom={selectRoomLabel} />
    </div>
  );
}
