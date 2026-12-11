/** Walking on the campus: what the page has to remember while someone does. */
import { useQuery } from "@tanstack/react-query";
import { useCallback, useState } from "react";

import type { CampusSite, TourStop } from "../../api/types";
import type { WalkFile } from "./walkGrid";
import { decodeWalk } from "./walkGrid";
import type { Motion } from "./walker";
import { STILL } from "./walker";
import type { WalkOrder, WalkProgress, WalkScene } from "./WalkRig";

const NO_STOPS: readonly TourStop[] = [];

async function loadGrid(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`The floor plan answered ${response.status}`);
  return decodeWalk((await response.json()) as WalkFile);
}

export function useWalk(site: CampusSite | null | undefined, isPaused: boolean) {
  const url = site?.walk?.url ?? null;
  const tour = site?.tour ?? NO_STOPS;
  const [order, setOrder] = useState<WalkOrder | null>(null);
  const [held, setHeld] = useState<Motion>(STILL);
  const [place, setPlace] = useState<number | null>(null);
  const [progress, setProgress] = useState<WalkProgress>("there");
  const { data: grid, isError } = useQuery({
    queryKey: ["walk", url],
    queryFn: () => loadGrid(url as string),
    enabled: url !== null && order !== null,
    staleTime: Infinity,
    retry: 1,
    structuralSharing: false, // a floor plan is large, and never changes
  });

  const go = useCallback((stop: TourStop, isJump: boolean) => {
    setOrder((last) => ({ id: (last?.id ?? 0) + 1, stop, isJump }));
  }, []);
  const hold = useCallback((part: Partial<Motion>) => setHeld((motion) => ({ ...motion, ...part })), []);
  const stop = useCallback(() => {
    setOrder(null);
    setHeld(STILL);
    setPlace(null);
    setProgress("there");
  }, []);

  const scene: WalkScene | null = order && grid ? { grid, tour, order, held, isPaused, onPlace: setPlace, onProgress: setProgress } : null;
  return {
    /** Where a walk starts. Null on a campus that cannot be walked. */
    entrance: url === null ? null : (tour.find(({ name }) => name === site?.walk?.start) ?? tour[0] ?? null),
    isWalking: order !== null,
    scene,
    place: place === null ? null : (tour[place] ?? null),
    message: walkMessage({ order, progress, isReady: Boolean(grid), isError }),
    go,
    hold,
    stop,
  };
}

type Situation = { order: WalkOrder | null; progress: WalkProgress; isReady: boolean; isError: boolean };

function walkMessage({ order, progress, isReady, isError }: Situation): string | null {
  if (!order) return null;
  if (isError) return "Walking could not start. Check your connection.";
  if (!isReady) return "Getting ready to walk…";
  if (progress === "blocked") return "You cannot walk there. Pick a spot on the floor.";
  if (progress === "going") return `Walking to ${order.stop.name}`;
  if (progress === "moved") return `${order.stop.name} cannot be reached on foot yet, so you were moved there.`;
  if (progress === "nowhere") return `${order.stop.name} cannot be visited in 3D yet.`;
  return null;
}
