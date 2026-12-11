import type { TourStop } from "../../api/types";

/** Which photo of which place is open. */
export type TourPosition = { stop: number; photo: number };

export function thumbnail(photo: string): string {
  return photo.replace(/\/([^/]+)$/, "/thumb/$1");
}

/** The photo after or before this one, of the same place. They go round. */
export function moveAlong(stops: readonly TourStop[], { stop, photo }: TourPosition, step: 1 | -1): TourPosition {
  const total = stops[stop]?.photos.length ?? 1;
  return { stop, photo: (photo + step + total) % total };
}
