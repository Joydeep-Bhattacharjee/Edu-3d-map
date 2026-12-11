/** A building modelled in Blender and exported as compressed .glb (PRD 8, 10). See gltfModel for the names it needs. */
import { useGLTF } from "@react-three/drei";
import type { ThreeEvent } from "@react-three/fiber";
import { useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";

import { findRoom, paintModel, roomsByMesh } from "./gltfModel";
import type { BuildingProps } from "./ProceduralBuilding";
import { footprintOf, rotationRadians } from "./sceneMath";

// Served from our own origin: drei's default is a Google CDN, which a campus network or CSP may block.
useGLTF.setDecoderPath("/draco/");

export function GltfBuilding({ building, index, mode, statuses, floorId, roomId, onSelectBuilding, onSelectRoom }: BuildingProps) {
  const { scene } = useGLTF(building.model_url as string);
  const model = useMemo(() => scene.clone(true), [scene]);
  const byMesh = useMemo(() => roomsByMesh(building), [building]);
  const selectedLevel = building.floors.find((f) => f.id === floorId)?.level ?? null;
  const fp = footprintOf(building, index);
  const invalidate = useThree((s) => s.invalidate);

  useEffect(() => {
    const undo = paintModel(model, byMesh, { mode, statuses, roomId, selectedLevel });
    invalidate(); // the canvas renders on demand: draw the new colours now
    return undo;
  }, [model, byMesh, statuses, roomId, mode, selectedLevel, invalidate]);

  const handleClick = (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation();
    const hit = findRoom(event.object, byMesh);
    if (hit && mode === "focused") onSelectRoom(hit.room, hit.floor);
    else onSelectBuilding(building);
  };

  return (
    <group position={[fp.x, 0, fp.z]} rotation={[0, rotationRadians(fp), 0]}>
      <primitive object={model} onClick={handleClick} />
    </group>
  );
}
