/** Sun, sky and shadows for a modelled campus. */
import { Environment } from "@react-three/drei";
import { useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { BackSide, Color, Float32BufferAttribute, NeutralToneMapping, NoToneMapping, Object3D, SphereGeometry } from "three";

const SKY_RADIUS = 1200;
const HAZE = "#eef0ea";
/** Height on the sky dome (-1 below, 1 above) and the colour there. */
const SKY: readonly (readonly [number, string])[] = [[-1, "#a8a88c"], [-0.06, "#d5d8c6"], [0, HAZE], [0.1, "#c9e0f0"], [0.4, "#86b8e4"], [1, "#4185cc"]];
const SUN: [number, number, number] = [115, 140, 25];
const SHADOW_HALF = { width: 95, height: 70 };

function skyColor(height: number): Color {
  const above = SKY.findIndex(([at]) => at >= height);
  const [toAt, to] = SKY[Math.max(above, 0)] ?? [1, HAZE];
  const [fromAt, from] = SKY[Math.max(above - 1, 0)] ?? [0, HAZE];
  const share = toAt === fromAt ? 0 : (height - fromAt) / (toAt - fromAt);
  return new Color(from).lerp(new Color(to), share);
}

function SkyDome({ radius }: { radius: number }) {
  const geometry = useMemo(() => {
    const sphere = new SphereGeometry(1, 32, 48);
    const position = sphere.getAttribute("position");
    const colors = Array.from({ length: position.count }, (_, i) => skyColor(position.getY(i)).toArray()).flat();
    sphere.setAttribute("color", new Float32BufferAttribute(colors, 3));
    return sphere;
  }, []);
  return (
    <mesh geometry={geometry} scale={radius} raycast={() => null} frustumCulled={false}>
      <meshBasicMaterial vertexColors side={BackSide} fog={false} depthWrite={false} toneMapped={false} />
    </mesh>
  );
}

export function Daylight({ middle }: { middle: readonly [number, number] }) {
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  const isPhone = useThree((s) => s.size.width < 640);
  const target = useMemo(() => new Object3D(), []);
  const [x, z] = middle;

  useEffect(() => {
    gl.toneMapping = NeutralToneMapping;
    // Shadows are redrawn when something changes (see GltfBuilding), not while the camera moves.
    gl.shadowMap.autoUpdate = false;
    gl.shadowMap.needsUpdate = true;
    invalidate();
    return () => {
      gl.toneMapping = NoToneMapping;
      gl.shadowMap.autoUpdate = true;
    };
  }, [gl, invalidate]);

  const mapSize = isPhone ? 1536 : 4096;
  return (
    <>
      <fog attach="fog" args={[HAZE, 280, 760]} />
      <SkyDome radius={SKY_RADIUS} />
      <Environment frames={1} resolution={128} environmentIntensity={0.55}>
        <SkyDome radius={50} />
      </Environment>
      <hemisphereLight args={["#ffffff", "#cfc7a8", 1.5]} />
      <primitive object={target} position={[x, 0, z]} />
      <directionalLight
        castShadow
        color="#fff1dc"
        intensity={2.4}
        position={[x + SUN[0], SUN[1], z + SUN[2]]}
        target={target}
        shadow-mapSize={[mapSize, mapSize]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.08}
      >
        <orthographicCamera attach="shadow-camera" args={[-SHADOW_HALF.width, SHADOW_HALF.width, SHADOW_HALF.height, -SHADOW_HALF.height, 10, 420]} />
      </directionalLight>
    </>
  );
}
