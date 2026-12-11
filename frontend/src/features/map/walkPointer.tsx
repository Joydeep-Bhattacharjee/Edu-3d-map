/** The mouse and fingers while walking: drag to look round, click or tap the floor to walk there. */
import { useFrame, useThree } from "@react-three/fiber";
import type { RefObject } from "react";
import { useCallback, useEffect, useMemo, useRef } from "react";
import type { Group, Material, Object3D } from "three";
import { MathUtils, Raycaster, Vector2 } from "three";

import type { Vec3 } from "./sceneMath";
import type { WalkGrid } from "./walkGrid";
import type { Walker } from "./walker";
import { aimAt } from "./walker";

const TAP_SLOP = 8; // pixels a finger may wander in a tap
const TAP_TIME = 500; // milliseconds
const SEE_THROUGH = 0.6; // glass clearer than this does not stop a tap: one walks round to what is behind it
const MARK_LIFT = 0.03; // metres above the floor, so the mark is not lost in it

type Spot = { x: number; y: number };
type Press = Spot & { id: number; moved: number; at: number };

export type PointerHandlers = {
  /** Radians to turn the head by. Keep the same functions from render to render. */
  onDrag: (yaw: number, pitch: number) => void;
  onTap: (spot: Spot) => void;
  /** Where the mouse is over the picture, or null when it is gone. */
  onHover: (spot: Spot | null) => void;
};

/** Dragging the picture turns the head, as in Street View. A short press without a drag is a tap. */
export function usePointer(fov: number, { onDrag, onTap, onHover }: PointerHandlers) {
  const get = useThree((s) => s.get);
  useEffect(() => {
    const { events, gl } = get();
    const area = (events.connected as HTMLElement | undefined) ?? gl.domElement;
    const touchAction = area.style.touchAction;
    let press: Press | null = null;
    const onDown = ({ button, pointerId, clientX, clientY, timeStamp }: PointerEvent) => {
      if (button !== 0 || press) return;
      press = { id: pointerId, x: clientX, y: clientY, moved: 0, at: timeStamp };
      onHover(null);
    };
    const onMove = ({ pointerId, clientX, clientY }: PointerEvent) => {
      if (press?.id !== pointerId) return;
      const [dx, dy] = [clientX - press.x, clientY - press.y];
      const perPixel = MathUtils.degToRad(fov) / get().size.height;
      onDrag(dx * perPixel, dy * perPixel);
      press = { ...press, x: clientX, y: clientY, moved: press.moved + Math.hypot(dx, dy) };
    };
    const onEnd = ({ type, pointerId, clientX, clientY, timeStamp }: PointerEvent) => {
      if (press?.id !== pointerId) return;
      const isTap = type === "pointerup" && press.moved < TAP_SLOP && timeStamp - press.at < TAP_TIME;
      press = null;
      if (isTap) onTap({ x: clientX, y: clientY });
    };
    const onOver = ({ pointerType, clientX, clientY }: PointerEvent) => {
      if (!press && pointerType === "mouse") onHover({ x: clientX, y: clientY });
    };
    const onLeave = () => onHover(null);
    const listen = [["pointerdown", onDown], ["pointermove", onOver], ["pointerleave", onLeave]] as const;
    const watch = [["pointermove", onMove], ["pointerup", onEnd], ["pointercancel", onEnd]] as const;
    area.style.touchAction = "none"; // a finger looks round instead of scrolling the page
    for (const [type, handler] of listen) area.addEventListener(type, handler);
    for (const [type, handler] of watch) window.addEventListener(type, handler);
    return () => {
      area.style.touchAction = touchAction;
      for (const [type, handler] of listen) area.removeEventListener(type, handler);
      for (const [type, handler] of watch) window.removeEventListener(type, handler);
    };
  }, [get, fov, onDrag, onTap, onHover]);
}

function isShown(object: Object3D): boolean {
  for (let node: Object3D | null = object; node; node = node.parent) if (!node.visible) return false;
  return true;
}

function isSeeThrough(object: Object3D): boolean {
  const { material } = object as Object3D & { material?: Material | Material[] };
  const all = Array.isArray(material) ? material : material ? [material] : [];
  return all.length > 0 && all.every((m) => m.transparent && m.opacity < SEE_THROUGH);
}

/** The spot on the floor under a point of the picture, in pixels of the page. */
export function useAim(grid: WalkGrid, walker: RefObject<Walker | null>) {
  const get = useThree((s) => s.get);
  const tools = useMemo(() => ({ raycaster: new Raycaster(), pointer: new Vector2() }), []);
  return useCallback(
    ({ x, y }: Spot): Vec3 | null => {
      const now = walker.current;
      if (!now) return null;
      const { camera, gl, scene } = get();
      const box = gl.domElement.getBoundingClientRect();
      const { raycaster, pointer } = tools;
      pointer.set(((x - box.left) / box.width) * 2 - 1, -((y - box.top) / box.height) * 2 + 1);
      raycaster.setFromCamera(pointer, camera);
      // The grounds and the sky do not take part: only the buildings stop a line of sight.
      const hit = raycaster.intersectObjects(scene.children, true).find(({ object }) => isShown(object) && !isSeeThrough(object));
      const { origin, direction } = raycaster.ray;
      return aimAt(grid, now, [origin.x, origin.y, origin.z], [direction.x, direction.y, direction.z], hit ? [hit.point.x, hit.point.y, hit.point.z] : null);
    },
    [get, grid, tools, walker],
  );
}

/** Where the mouse would send the walker. Worked out at most once a frame: it looks through the whole scene. */
export function useHover(aim: (spot: Spot) => Vec3 | null) {
  const invalidate = useThree((s) => s.invalidate);
  const spot = useRef<Vec3 | null>(null);
  const latest = useRef<Spot | null>(null);
  const frame = useRef(0);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  const onHover = useCallback(
    (at: Spot | null) => {
      latest.current = at;
      if (!at) {
        spot.current = null;
        invalidate();
        return;
      }
      if (frame.current) return;
      frame.current = requestAnimationFrame(() => {
        frame.current = 0;
        spot.current = latest.current ? aim(latest.current) : null;
        invalidate();
      });
    },
    [aim, invalidate],
  );
  return { spot, onHover };
}

/** A ring on the floor: where a click would go, or where the walk is going. */
export function FloorMark({ at }: { at: () => Vec3 | null }) {
  const mark = useRef<Group>(null);
  useFrame(() => {
    const ring = mark.current;
    const spot = at();
    if (!ring) return;
    ring.visible = spot !== null;
    if (spot) ring.position.set(spot[0], spot[1] + MARK_LIFT, spot[2]);
  });
  return (
    <group ref={mark} visible={false} rotation-x={-Math.PI / 2}>
      <mesh raycast={() => null} renderOrder={2}>
        <ringGeometry args={[0.3, 0.36, 48]} />
        <meshBasicMaterial color="#1b1b1f" transparent opacity={0.45} depthWrite={false} />
      </mesh>
      <mesh raycast={() => null} renderOrder={3}>
        <ringGeometry args={[0.2, 0.3, 48]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={0.92} depthWrite={false} />
      </mesh>
    </group>
  );
}
