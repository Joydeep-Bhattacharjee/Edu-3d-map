/** A building modelled in Blender and exported as compressed .glb (PRD 8, 10). See gltfModel for the names it needs. */
import { useGLTF } from "@react-three/drei";
import type { ThreeEvent } from "@react-three/fiber";
import { useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import type { Object3D } from "three";

import { findRoom, paintModel, roomsByMesh } from "./gltfModel";
import { growPlants } from "./plants";
import type { BuildingProps } from "./ProceduralBuilding";
import { footprintOf, isDrag, rotationRadians } from "./sceneMath";
import type { Surfaces } from "./surfaces";
import { dressModel, useSurfaces } from "./surfaces";

// Served from our own origin: drei's default is a Google CDN, which a campus network or CSP may block.
useGLTF.setDecoderPath("/draco/");

/** A copy of a loaded model with its textures on and its plants grown. */
export function realisticCopy(scene: Object3D, surfaces: Surfaces): Object3D {
  const copy = scene.clone(true);
  dressModel(copy, surfaces);
  const [leaves, bark] = [surfaces.get("leafClump"), surfaces.get("trunk")];
  if (leaves && bark) growPlants(copy, leaves, bark);
  return copy;
}

export function GltfBuilding({ building, index, mode, statuses, floorId, roomId, onSelectBuilding, onSelectRoom }: BuildingProps) {
  const { scene } = useGLTF(building.model_url as string);
  const surfaces = useSurfaces();
  const model = useMemo(() => realisticCopy(scene, surfaces), [scene, surfaces]);
  const byMesh = useMemo(() => roomsByMesh(building), [building]);
  const selectedLevel = building.floors.find((f) => f.id === floorId)?.level ?? null;
  const fp = footprintOf(building, index);
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);

  useEffect(() => {
    const undo = paintModel(model, byMesh, { mode, statuses, roomId, selectedLevel });
    gl.shadowMap.needsUpdate = true;
    invalidate(); // the canvas renders on demand: draw the new colours now
    return undo;
  }, [model, byMesh, statuses, roomId, mode, selectedLevel, gl, invalidate]);

  const handleClick = (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation();
    if (isDrag(event)) return;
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
