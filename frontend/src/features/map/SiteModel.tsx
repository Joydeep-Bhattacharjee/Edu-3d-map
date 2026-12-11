/** The campus grounds: road, canopy, trees. Scenery only, so a tap goes through to the buildings. */
import { useGLTF } from "@react-three/drei";
import { useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";

import { realisticCopy } from "./GltfBuilding";
import { useSurfaces } from "./surfaces";

/** Everything that could stand in front of an open building. See scripts/campus-model/site.mjs. */
const TALL_PART = "SITE_TALL";

export function SiteModel({ url, hasOpenBuilding }: { url: string; hasOpenBuilding: boolean }) {
  const { scene } = useGLTF(url);
  const surfaces = useSurfaces();
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  const model = useMemo(() => {
    const copy = realisticCopy(scene, surfaces);
    copy.traverse((node) => {
      node.raycast = () => undefined;
    });
    return copy;
  }, [scene, surfaces]);

  useEffect(() => {
    const tall = model.getObjectByName(TALL_PART);
    if (tall) tall.visible = !hasOpenBuilding;
    gl.shadowMap.needsUpdate = true;
    invalidate();
  }, [model, hasOpenBuilding, gl, invalidate]);

  return <primitive object={model} />;
}
