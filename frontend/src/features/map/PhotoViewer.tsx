/** All the real photos of one place, over the whole screen. */
import { useEffect, useRef } from "react";

import type { TourStop } from "../../api/types";
import type { TourPosition } from "./photoTour";
import { moveAlong, thumbnail } from "./photoTour";

type Props = {
  stops: readonly TourStop[];
  at: TourPosition;
  /** What is behind the photos. */
  from?: "map" | "walk";
  onMove: (at: TourPosition) => void;
  /** Absent on a campus that cannot be walked. */
  onWalk?: (stop: TourStop) => void;
  onClose: () => void;
};

const ARROW = "absolute top-1/2 grid size-12 -translate-y-1/2 place-items-center rounded-full bg-black/55 text-3xl leading-none hover:bg-black/80";
const CHIP = "rounded-[6px] border border-white/50 px-3 py-2 text-sm font-semibold hover:bg-white/15";

export function PhotoViewer({ stops, at, from = "map", onMove, onWalk, onClose }: Props) {
  const stop = stops[at.stop];
  const close = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    close.current?.focus();
    return () => {
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      else if (event.key === "ArrowRight") onMove(moveAlong(stops, at, 1));
      else if (event.key === "ArrowLeft") onMove(moveAlong(stops, at, -1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [stops, at, onMove, onClose]);

  if (!stop) return null;
  const total = stop.photos.length;
  const caption = stop.captions?.[stop.photos[at.photo] ?? ""];
  return (
    <div role="dialog" aria-modal="true" aria-label={`Photos of ${stop.name}`} className="fixed inset-0 z-50 flex flex-col bg-[#101114] text-white [&_*:focus-visible]:outline-white">
      <header className="flex flex-wrap items-center gap-3 px-4 py-3">
        <div className="mr-auto">
          <h2 className="text-lg leading-tight font-bold">{stop.name}</h2>
          <p className="text-sm text-white/75" aria-live="polite">
            {stop.area} · photo {at.photo + 1} of {total}
          </p>
        </div>
        {onWalk && (
          <button type="button" className={CHIP} onClick={() => onWalk(stop)}>
            Walk here in 3D
          </button>
        )}
        <button ref={close} type="button" className={CHIP} onClick={onClose}>
          Back to {from}
        </button>
      </header>
      <div className="relative min-h-0 flex-1">
        <img key={stop.photos[at.photo]} src={stop.photos[at.photo]} alt={`${stop.name}, ${stop.area}`} className="absolute inset-0 size-full object-contain" />
        {total > 1 && (
          <>
            <button type="button" className={`${ARROW} left-3`} aria-label="Previous photo" onClick={() => onMove(moveAlong(stops, at, -1))}>
              ‹
            </button>
            <button type="button" className={`${ARROW} right-3`} aria-label="Next photo" onClick={() => onMove(moveAlong(stops, at, 1))}>
              ›
            </button>
          </>
        )}
      </div>
      <p aria-live="polite" className={caption ? "shrink-0 p-3 text-center text-base font-semibold" : "sr-only"}>
        {caption}
      </p>
      {total > 1 && (
        <ul aria-label={`All photos of ${stop.name}`} className="flex shrink-0 gap-2 overflow-x-auto p-3">
          {stop.photos.map((photo, index) => (
            <li key={photo} className="shrink-0 first:ml-auto last:mr-auto">
              <button type="button" aria-label={`Photo ${index + 1} of ${total}`} aria-current={index === at.photo} className={`block ${index === at.photo ? "opacity-100" : "opacity-60 hover:opacity-100"}`} onClick={() => onMove({ ...at, photo: index })}>
                <img src={thumbnail(photo)} alt="" width={160} height={120} loading="lazy" className={`h-16 w-28 rounded-[4px] object-cover ${index === at.photo ? "outline-3 outline-white" : ""}`} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
