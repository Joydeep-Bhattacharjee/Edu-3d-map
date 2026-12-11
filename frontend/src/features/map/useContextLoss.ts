import { useThree } from "@react-three/fiber";
import { useEffect } from "react";

/** Phones drop the context when the tab sleeps and usually give it back at once. */
const RESTORE_GRACE_MS = 2_000;

/**
 * Calls onLost when the WebGL context is gone for good (PRD 9: then open the list view).
 * Listeners are removed on unmount: the renderer drops its own context when the map closes,
 * and that must not count as a failure.
 */
export function useContextLoss(onLost: () => void): void {
  const canvas = useThree((s) => s.gl.domElement);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    let timer = 0;
    const handleLost = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(onLost, RESTORE_GRACE_MS);
    };
    const handleRestored = () => {
      window.clearTimeout(timer);
      invalidate();
    };
    canvas.addEventListener("webglcontextlost", handleLost);
    canvas.addEventListener("webglcontextrestored", handleRestored);
    return () => {
      window.clearTimeout(timer);
      canvas.removeEventListener("webglcontextlost", handleLost);
      canvas.removeEventListener("webglcontextrestored", handleRestored);
    };
  }, [canvas, invalidate, onLost]);
}
