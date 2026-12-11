import type { RefObject } from "react";
import { useEffect, useState } from "react";

/** Shows one element over the whole screen. `toggle` is undefined where the browser cannot. */
export function useFullScreen(element: RefObject<HTMLElement | null>): { isFullScreen: boolean; toggle: (() => void) | undefined } {
  const [isFullScreen, setFullScreen] = useState(false);
  useEffect(() => {
    const update = () => setFullScreen(document.fullscreenElement !== null);
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, []);
  if (!document.fullscreenEnabled) return { isFullScreen, toggle: undefined };
  const toggle = () => {
    const change = document.fullscreenElement ? document.exitFullscreen() : element.current?.requestFullscreen();
    change?.catch(() => undefined); // refused: the map stays as it is
  };
  return { isFullScreen, toggle };
}
