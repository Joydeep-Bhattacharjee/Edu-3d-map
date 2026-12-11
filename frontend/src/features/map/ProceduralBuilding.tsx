/**
 * Stylised low-poly building generated from data (PRD 10): one slab per floor
 * and one box per room. Used until a Blender .glb exists for the building.
 * Labels are drawn by the DOM label layer (SceneLabels), not inside the canvas.
 */
import { Edges, useCursor } from "@react-three/drei";
import type { ThreeEvent } from "@react-three/fiber";
import { useThree } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { InstancedMesh } from "three";
import { Color, Object3D } from "three";

import type { Building, Floor, Room, RoomStatus } from "../../api/types";
import { STATUS_META, displayState } from "../../lib/status";
import { SELECTED_LIFT } from "./labelPlacement";
import { FLOOR_HEIGHT, SLAB, facadeWindows, floorY, footprintOf, isDrag, layoutOf, roomPlacement, rotationRadians } from "./sceneMath";

export type BuildingMode = "overview" | "focused" | "dimmed";

export type BuildingProps = {
  building: Building;
  index: number;
  mode: BuildingMode;
  statuses: ReadonlyMap<number, RoomStatus>;
  floorId: number | null;
  roomId: number | null;
  onSelectBuilding: (building: Building) => void;
  onSelectRoom: (room: Room, floor: Floor) => void;
};

const MASS = "#d9d3c5";
const MASS_ALT = "#cec7b7";
const PLATE = "#bdb5a4";

function FloorSlab({ level, w, d, mode }: { level: number; w: number; d: number; mode: BuildingMode | "ghost" }) {
  const height = FLOOR_HEIGHT - 0.12;
  const isGhost = mode === "ghost" || mode === "dimmed";
  return (
    <mesh position={[0, floorY(level) + height / 2, 0]}>
      <boxGeometry args={[w, height, d]} />
      <meshStandardMaterial
        color={level % 2 ? MASS_ALT : MASS}
        transparent={isGhost}
        opacity={mode === "ghost" ? 0.16 : mode === "dimmed" ? 0.35 : 1}
        depthWrite={!isGhost}
      />
      {!isGhost && <Edges color="#8f8778" />}
    </mesh>
  );
}

type FacadeProps = Pick<BuildingProps, "building" | "index" | "statuses"> & { isDimmed: boolean };

/** Every room's status on the outside walls. One draw call per building, however many rooms it has. */
function Facade({ building, index, statuses, isDimmed }: FacadeProps) {
  const mesh = useRef<InstancedMesh>(null);
  const invalidate = useThree((s) => s.invalidate);
  const windows = useMemo(() => facadeWindows(building, footprintOf(building, index)), [building, index]);

  useLayoutEffect(() => {
    const target = mesh.current;
    if (!target) return;
    const slot = new Object3D();
    const color = new Color();
    windows.forEach((w, i) => {
      slot.position.set(...w.position);
      slot.scale.set(...w.size);
      slot.updateMatrix();
      target.setMatrixAt(i, slot.matrix);
      target.setColorAt(i, color.set(STATUS_META[displayState(statuses.get(w.roomId))].scene));
    });
    target.instanceMatrix.needsUpdate = true;
    if (target.instanceColor) target.instanceColor.needsUpdate = true;
    invalidate();
  }, [windows, statuses, invalidate]);

  if (windows.length === 0) return null;
  // No raycast: a tap goes through to the building behind the windows.
  return (
    <instancedMesh key={windows.length} ref={mesh} args={[undefined, undefined, windows.length]} raycast={() => null} frustumCulled={false}>
      <boxGeometry />
      <meshStandardMaterial roughness={0.85} transparent={isDimmed} opacity={isDimmed ? 0.35 : 1} depthWrite={!isDimmed} />
    </instancedMesh>
  );
}

type RoomBlockProps = {
  room: Room;
  floor: Floor;
  position: [number, number, number];
  size: [number, number, number];
  status: RoomStatus | undefined;
  isSelected: boolean;
  onSelect: (room: Room, floor: Floor) => void;
};

function RoomBlock({ room, floor, position, size, status, isSelected, onSelect }: RoomBlockProps) {
  const [isHovered, setHovered] = useState(false);
  useCursor(isHovered);
  const meta = STATUS_META[displayState(status)];
  const lifted: [number, number, number] = [position[0], position[1] + (isSelected ? SELECTED_LIFT : 0), position[2]];

  const handleClick = (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation();
    if (!isDrag(event)) onSelect(room, floor);
  };

  return (
    <group position={lifted}>
      <mesh
        name={room.mesh_name}
        onClick={handleClick}
        onPointerOver={(e) => {
          e.stopPropagation();
          setHovered(true);
        }}
        onPointerOut={() => setHovered(false)}
      >
        <boxGeometry args={size} />
        <meshStandardMaterial
          color={meta.scene}
          emissive={meta.scene}
          emissiveIntensity={isSelected ? 0.35 : isHovered ? 0.18 : 0}
          roughness={0.85}
        />
        <Edges color={isSelected ? "#16181d" : "#2b2e35"} lineWidth={isSelected ? 2 : 1} />
      </mesh>
    </group>
  );
}

export function ProceduralBuilding({ building, index, mode, statuses, floorId, roomId, onSelectBuilding, onSelectRoom }: BuildingProps) {
  const [isHovered, setHovered] = useState(false);
  useCursor(isHovered && mode !== "focused");
  const fp = footprintOf(building, index);
  const floors = building.floors;
  const selected = floors.find((f) => f.id === floorId) ?? floors.find((f) => f.level === 0) ?? floors[0];

  const selectBuilding = (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation();
    if (!isDrag(event)) onSelectBuilding(building);
  };

  if (mode !== "focused" || !selected) {
    return (
      <group
        position={[fp.x, 0, fp.z]}
        rotation={[0, rotationRadians(fp), 0]}
        onClick={selectBuilding}
        onPointerOver={() => setHovered(true)}
        onPointerOut={() => setHovered(false)}
      >
        {floors.map((f) => (
          <FloorSlab key={f.id} level={f.level} w={fp.w} d={fp.d} mode={mode} />
        ))}
        <Facade building={building} index={index} statuses={statuses} isDimmed={mode === "dimmed"} />
      </group>
    );
  }

  const rooms = selected.rooms;
  return (
    <group position={[fp.x, 0, fp.z]} rotation={[0, rotationRadians(fp), 0]}>
      {floors
        .filter((f) => f.level < selected.level)
        .map((f) => (
          <FloorSlab key={f.id} level={f.level} w={fp.w} d={fp.d} mode="ghost" />
        ))}
      <mesh position={[0, floorY(selected.level) + SLAB / 2, 0]}>
        <boxGeometry args={[fp.w + 1, SLAB, fp.d + 1]} />
        <meshStandardMaterial color={PLATE} />
      </mesh>
      {rooms.map((room, i) => {
        const { position, size } = roomPlacement(layoutOf(room, i, rooms.length, fp), selected.level);
        return (
          <RoomBlock
            key={room.id}
            room={room}
            floor={selected}
            position={position}
            size={size}
            status={statuses.get(room.id)}
            isSelected={room.id === roomId}
            onSelect={onSelectRoom}
          />
        );
      })}
    </group>
  );
}
