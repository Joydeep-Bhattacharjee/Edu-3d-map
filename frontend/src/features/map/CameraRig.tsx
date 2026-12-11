/** Where the map's camera goes, and how drags, wheels and fingers move it. */
import { CameraControls } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import type { ComponentRef, RefObject } from "react";
import { useEffect, useMemo, useRef } from "react";
import { Vector3 } from "three";

import { prefersReducedMotion } from "../../lib/motion";
import type { CameraFrame } from "./cameraMath";
import { centredFrame, fitFrame, focalShift, isPhoneSize, mapInsets, twistBetween } from "./cameraMath";
import type { Vec3 } from "./sceneMath";

/** A press of a zoom button. A new id asks again for the same direction. */
export type ZoomRequest = { id: number; direction: 1 | -1 };

/** Fly to a place. A new id flies there again. */
export type FlightRequest = { id: number; to: Vec3 };

/** Turn the map: a step clockwise (1) or back (-1), or north up again (0). */
export type TurnRequest = { id: number; direction: 1 | -1 | 0 };

const ZOOM_STEP = 0.65;
const TURN_STEP = Math.PI / 4;
const FLIGHT_DISTANCE = 48;
const STRAIGHT_DOWN = 0.02; // radians off it, so that the camera knows which way is up
const FLATTEST = { map: Math.PI / 3, model: Math.PI * 0.47 }; // how far the view tilts down to the ground

type Controls = ComponentRef<typeof CameraControls>;

/** Turning two fingers turns the map with them. Pinching and dragging them already zooms and moves it. */
function useTwist(controls: RefObject<Controls | null>, isOn: boolean) {
  const get = useThree((s) => s.get);
  useEffect(() => {
    if (!isOn) return;
    const { events, gl } = get();
    const area = (events.connected as HTMLElement | undefined) ?? gl.domElement;
    let last: number | null = null;
    const onTouch = ({ touches }: TouchEvent) => {
      const [a, b] = [touches[0], touches[1]];
      const angle = a && b && touches.length === 2 ? Math.atan2(b.clientY - a.clientY, b.clientX - a.clientX) : null;
      if (angle !== null && last !== null) void controls.current?.rotate(twistBetween(last, angle), 0, false);
      last = angle;
    };
    const kinds = ["touchstart", "touchmove", "touchend", "touchcancel"] as const;
    for (const kind of kinds) area.addEventListener(kind, onTouch, { passive: true });
    return () => {
      for (const kind of kinds) area.removeEventListener(kind, onTouch);
    };
  }, [controls, get, isOn]);
}

type Props = {
  frameFor: (isPortrait: boolean) => CameraFrame;
  hasBuilding: boolean;
  hasRoom: boolean;
  /** Where the selected room is. A modelled room without a layout has no known position. */
  roomAnchor: Vec3 | null;
  zoom: ZoomRequest;
  flight: FlightRequest;
  turn: TurnRequest;
  /** From the campus toward the camera. */
  view: Vec3;
  isFlat: boolean;
  /** Someone else moves the camera. */
  isAway: boolean;
  /** Turned so that it points north. */
  needle: RefObject<HTMLElement | null>;
};

/**
 * Moves the camera when the view to fit changes, or when the screen turns between portrait and
 * landscape. Plain resizes (a phone keyboard opening, a window drag) keep the user's view.
 * Opening a room panel only shifts the view, so the room stays in the part still visible.
 */
export function CameraRig({ frameFor, hasBuilding, hasRoom, roomAnchor, zoom, flight, turn, view, isFlat, isAway, needle }: Props) {
  const controls = useRef<Controls>(null);
  const getState = useThree((s) => s.get);
  const isPortrait = useThree((s) => s.size.width < s.size.height);
  const frame = useMemo(() => frameFor(isPortrait), [frameFor, isPortrait]);

  useTwist(controls, !isAway);

  useEffect(() => {
    if (isAway) return;
    const { size } = getState();
    const insets = mapInsets(size, { hasBuilding, hasRoom: false });
    const { position, target } = fitFrame(centredFrame(frame, size, insets), size, insets);
    controls.current?.normalizeRotations(); // after many turns, go back the short way
    void controls.current?.setLookAt(...position, ...target, !prefersReducedMotion());
  }, [frame, hasBuilding, isAway, getState]);

  useEffect(() => {
    const rig = controls.current;
    if (!rig || isAway) return;
    const { size } = getState();
    const isAnimated = !prefersReducedMotion();
    // The sheet leaves a phone little room: centre the chosen room itself, not its floor.
    if (roomAnchor && isPhoneSize(size)) void rig.moveTo(...roomAnchor, isAnimated);
    const distance = rig.getPosition(new Vector3(), true).distanceTo(rig.getTarget(new Vector3(), true));
    const insets = mapInsets(size, { hasBuilding, hasRoom });
    const [x, y] = focalShift(size, insets, distance);
    void rig.setFocalOffset(x, y, 0, isAnimated);
  }, [frame, hasBuilding, hasRoom, roomAnchor, isAway, getState]);

  useEffect(() => {
    const rig = controls.current;
    if (!rig || zoom.id === 0) return;
    void rig.dollyTo(rig.distance * (zoom.direction === 1 ? ZOOM_STEP : 1 / ZOOM_STEP), !prefersReducedMotion());
  }, [zoom]);

  useEffect(() => {
    const rig = controls.current;
    if (!rig || flight.id === 0) return;
    const [x, y, z] = flight.to;
    const away = new Vector3(...view).setLength(FLIGHT_DISTANCE);
    void rig.setLookAt(x + away.x, y + away.y, z + away.z, x, y, z, !prefersReducedMotion());
  }, [flight, view]);

  useEffect(() => {
    const rig = controls.current;
    if (!rig || turn.id === 0) return;
    const isAnimated = !prefersReducedMotion();
    if (turn.direction !== 0) {
      void rig.rotate(turn.direction * TURN_STEP, 0, isAnimated);
      return;
    }
    rig.normalizeRotations();
    void rig.rotateTo(0, isFlat ? STRAIGHT_DOWN : rig.polarAngle, isAnimated);
    // Only a press turns the map, not the switch between flat and 3D.
  }, [turn]);

  // On the flat map a drag moves the map, as on any street map, and the right button turns it.
  useEffect(() => {
    const rig = controls.current;
    if (!rig || !isFlat) return;
    const [{ left, right }, { one, three }] = [{ ...rig.mouseButtons }, { ...rig.touches }];
    rig.mouseButtons.left = right;
    rig.mouseButtons.right = left;
    rig.touches.one = three as typeof one;
    rig.verticalDragToForward = true; // along the ground, also when tilted
    return () => {
      rig.mouseButtons.left = left;
      rig.mouseButtons.right = right;
      rig.touches.one = one;
      rig.verticalDragToForward = false;
    };
  }, [isFlat]);

  useFrame(() => {
    if (needle.current && controls.current) needle.current.style.transform = `rotate(${controls.current.azimuthAngle.toFixed(3)}rad)`;
  });

  // dollyToCursor: the wheel and a pinch zoom in on what is under them.
  return <CameraControls ref={controls} makeDefault enabled={!isAway} minDistance={5} maxDistance={420} maxPolarAngle={isFlat ? FLATTEST.map : FLATTEST.model} dollyToCursor smoothTime={0.2} />;
}
