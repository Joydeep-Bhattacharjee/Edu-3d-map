/** Moves the camera like a person: feet on the floor, walls in the way, stairs underfoot. */
import { useFrame, useThree } from "@react-three/fiber";
import type { RefObject } from "react";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { PerspectiveCamera } from "three";

import type { TourStop } from "../../api/types";
import { prefersReducedMotion } from "../../lib/motion";
import type { Vec3 } from "./sceneMath";
import type { WalkGrid } from "./walkGrid";
import { findRoute, standNear } from "./walkGrid";
import type { Motion, Walker } from "./walker";
import { EYE_HEIGHT, facing, headTo, isStill, isWalkingKey, motionOf, moveOn, placeNear, standAt, turnedBy, walkTo } from "./walker";
import { FloorMark, useAim, useHover, usePointer } from "./walkPointer";

/** Go to a place. A new id goes there again. */
export type WalkOrder = { id: number; stop: TourStop; isJump: boolean };

/** How the last order or tap went. "moved": there was no way on foot. "blocked": a tap where one cannot walk. */
export type WalkProgress = "going" | "there" | "moved" | "nowhere" | "blocked";

export type WalkScene = {
  grid: WalkGrid;
  tour: readonly TourStop[];
  order: WalkOrder;
  /** What the buttons on the screen ask for. */
  held: Motion;
  /** Something else has the keyboard, such as an open photo. */
  isPaused: boolean;
  /** Called with a place of the tour when the walker comes to it. */
  onPlace: (stop: number | null) => void;
  onProgress: (progress: WalkProgress) => void;
};

const LENS = { fov: 68, near: 0.1 }; // the map's narrow view would show one wall
const LONGEST_FRAME = 0.1; // seconds, so a slow frame is not a leap
const PACE = 0.75; // metres a step
const BOB = 0.022; // metres the head rises and falls

/** Where to stand for the photos of a place. */
function spotOf(grid: WalkGrid, { x, y, z }: TourStop): Vec3 | null {
  return standNear(grid, [x, y - EYE_HEIGHT, z]);
}

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.matches("input, select, textarea, [contenteditable]");
}

function useLens() {
  const get = useThree((s) => s.get);
  useEffect(() => {
    const { camera, invalidate } = get();
    if (!(camera instanceof PerspectiveCamera)) return;
    const { fov, near } = camera;
    const use = (lens: { fov: number; near: number }) => {
      Object.assign(camera, lens);
      camera.updateProjectionMatrix();
      invalidate();
    };
    use(LENS);
    return () => use({ fov, near });
  }, [get]);
}

/** The walking keys that are down. */
function useKeys(isPaused: boolean): ReadonlySet<string> {
  const invalidate = useThree((s) => s.invalidate);
  const codes = useMemo(() => new Set<string>(), []);
  useEffect(() => {
    if (isPaused) return;
    const release = () => codes.clear();
    const onDown = (event: KeyboardEvent) => {
      if (!isWalkingKey(event.code) || isTyping(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;
      event.preventDefault();
      codes.add(event.code);
      invalidate();
    };
    const onUp = (event: KeyboardEvent) => codes.delete(event.code);
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    window.addEventListener("blur", release);
    return () => {
      release();
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
      window.removeEventListener("blur", release);
    };
  }, [codes, isPaused, invalidate]);
  return codes;
}

/** Carries out each order to go to a place of the tour. */
function useOrders(walker: RefObject<Walker | null>, { grid, tour, order, onProgress }: WalkScene, isSteady: boolean) {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    const { stop, isJump } = order;
    const goal = spotOf(grid, stop);
    const now = walker.current;
    if (!goal) {
      const refuge = tour.map((other) => spotOf(grid, other)).find((spot) => spot !== null);
      if (!now && refuge) walker.current = standAt(refuge, facing(stop.look)); // a walk has to start somewhere
      onProgress("nowhere");
      invalidate();
      return;
    }
    const isOnFoot = now !== null && !isJump && !isSteady;
    const route = isOnFoot ? findRoute(grid, now.at, goal) : null;
    walker.current = now && route ? walkTo(now, route, facing(stop.look)) : standAt(goal, facing(stop.look));
    onProgress(route ? "going" : isOnFoot ? "moved" : "there");
    invalidate();
  }, [walker, grid, tour, order, isSteady, onProgress, invalidate]);
}

/** The mouse and fingers: drag to look round, click or tap a floor to walk there. */
function usePointerWalk(walker: RefObject<Walker | null>, grid: WalkGrid, isSteady: boolean, onProgress: WalkScene["onProgress"]) {
  const invalidate = useThree((s) => s.invalidate);
  const aim = useAim(grid, walker);
  const { spot: hover, onHover } = useHover(aim);
  const onDrag = useCallback(
    (yaw: number, pitch: number) => {
      if (walker.current) walker.current = turnedBy(walker.current, yaw, pitch);
      invalidate();
    },
    [walker, invalidate],
  );
  const onTap = useCallback(
    (spot: { x: number; y: number }) => {
      const [now, goal] = [walker.current, aim(spot)];
      const next = now && goal ? headTo(now, grid, goal) : null;
      if (!next || !goal) {
        onProgress("blocked");
        return;
      }
      walker.current = isSteady && next.route ? standAt(goal, next.route.yaw) : next;
      onProgress("there");
      invalidate();
    },
    [walker, aim, grid, isSteady, onProgress, invalidate],
  );
  usePointer(LENS.fov, { onDrag, onTap, onHover });
  return hover;
}

export function WalkRig(scene: WalkScene) {
  const { grid, tour, held, isPaused, onPlace, onProgress } = scene;
  const invalidate = useThree((s) => s.invalidate);
  const walker = useRef<Walker | null>(null);
  const place = useRef<number | null>(null);
  const walked = useRef(0);
  const wasSteered = useRef(false);
  const codes = useKeys(isPaused);
  const isSteady = useMemo(prefersReducedMotion, []);

  useLens();
  useOrders(walker, scene, isSteady);
  const hover = usePointerWalk(walker, grid, isSteady, onProgress);

  useEffect(() => {
    invalidate(); // the canvas renders on demand: start moving
  }, [held, invalidate]);

  // After the map's own camera controls, which run earlier in the frame, so this has the last word.
  useFrame(({ camera }, seconds) => {
    const before = walker.current;
    if (!before) return;
    const motion = motionOf(codes, held);
    const now = moveOn(before, grid, motion, Math.min(seconds, LONGEST_FRAME));
    walker.current = now;
    walked.current += Math.hypot(now.eye[0] - before.eye[0], now.eye[2] - before.eye[2]);
    const bob = isSteady ? 0 : Math.sin((walked.current / PACE) * 2 * Math.PI) * BOB;
    camera.position.set(now.eye[0], now.eye[1] + bob, now.eye[2]);
    camera.rotation.set(now.pitch, now.yaw, 0, "YXZ");
    if (before.route && !now.route) {
      hover.current = null; // worked out from where the walk began: no longer under the mouse
      onProgress("there");
    }
    const here = placeNear(tour, now.at);
    if (here !== place.current) {
      place.current = here;
      onPlace(here);
    }
    const isSteered = motion.forward !== 0 || motion.sideways !== 0 || motion.turn !== 0;
    if (isSteered) hover.current = null; // the mouse is no longer over that spot
    if (isSteered && !wasSteered.current) onProgress("there"); // walking on: the last message is old news
    wasSteered.current = isSteered;
    if (isSteered || !isStill(now)) invalidate();
  });
  return <FloorMark at={() => walker.current?.route?.points.at(-1) ?? hover.current} />;
}
