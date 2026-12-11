/** What is on the screen while walking: where you are, buttons to hold, and places to go. */
import type { MouseEvent } from "react";
import { useEffect, useRef, useState } from "react";

import type { TourStop } from "../../api/types";
import type { Motion } from "./walker";

type Props = {
  tour: readonly TourStop[];
  place: TourStop | null;
  message: string | null;
  /** Something else has the keyboard, such as an open photo. */
  isPaused: boolean;
  onHold: (part: Partial<Motion>) => void;
  onGo: (stop: TourStop) => void;
  onPhotos: (stop: TourStop) => void;
  onExit: () => void;
};

type HeldButton = { label: string; sign: string; press: Partial<Motion>; release: Partial<Motion> };

const BUTTONS: readonly HeldButton[] = [
  { label: "Turn left", sign: "↺", press: { turn: 1 }, release: { turn: 0 } },
  { label: "Walk back", sign: "↓", press: { forward: -1 }, release: { forward: 0 } },
  { label: "Walk forward", sign: "↑", press: { forward: 1 }, release: { forward: 0 } },
  { label: "Turn right", sign: "↻", press: { turn: -1 }, release: { turn: 0 } },
];
const NUDGE = 600; // milliseconds that a plain click walks or turns for
const LIGHT = "btn bg-white/95 text-ink hover:bg-paper-2";

function HoldButton({ label, sign, press, release, onHold }: HeldButton & { onHold: Props["onHold"] }) {
  const isKeyDown = useRef(false);
  const letGo = () => onHold(release);
  /** A screen reader or a voice command sends a click with no press before it. */
  const onPlainClick = ({ detail }: MouseEvent) => {
    const isEndOfPress = detail !== 0 || isKeyDown.current;
    isKeyDown.current = false;
    if (isEndOfPress) return;
    onHold(press);
    window.setTimeout(letGo, NUDGE);
  };
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className="grid size-13 touch-none place-items-center rounded-[6px] bg-white/95 text-2xl font-bold text-ink select-none hover:bg-paper-2 active:bg-brand active:text-paper"
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture?.(event.pointerId); // sliding off the button does not stop the walk
        onHold(press);
      }}
      onPointerUp={letGo}
      onPointerCancel={letGo}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        isKeyDown.current = true;
        onHold(press);
      }}
      onKeyUp={letGo}
      onClick={onPlainClick}
      onBlur={() => {
        isKeyDown.current = false;
        letGo();
      }}
      onContextMenu={(event) => event.preventDefault()} // a long press on a phone
    >
      {sign}
    </button>
  );
}

function PlaceList({ tour, onGo }: { tour: readonly TourStop[]; onGo: (stop: TourStop) => void }) {
  const areas = [...new Set(tour.map((stop) => stop.area))];
  return (
    <div className="plate max-h-[45vh] w-72 max-w-full overflow-y-auto py-2 text-ink">
      {areas.map((area) => (
        <section key={area} aria-label={area}>
          <h3 className="px-4 pt-2 pb-1 text-xs font-bold text-brand">{area}</h3>
          <ul>
            {tour
              .filter((stop) => stop.area === area)
              .map((stop) => (
                <li key={stop.name}>
                  <button type="button" className="w-full px-4 py-2 text-left text-sm font-semibold hover:bg-paper-2" onClick={() => onGo(stop)}>
                    {stop.name}
                  </button>
                </li>
              ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export function WalkHud({ tour, place, message, isPaused, onHold, onGo, onPhotos, onExit }: Props) {
  const [isListOpen, setListOpen] = useState(false);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => panel.current?.focus(), []); // the button that started the walk is gone
  useEffect(() => {
    if (isPaused) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (isListOpen) setListOpen(false);
      else onExit();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isPaused, isListOpen, onExit]);

  const goTo = (stop: TourStop) => {
    setListOpen(false);
    panel.current?.focus(); // so the walking keys work at once
    onGo(stop);
  };

  return (
    <div ref={panel} tabIndex={-1} role="group" aria-label="Walking" className="pointer-events-none absolute inset-x-3 bottom-4 z-20 flex flex-col items-center gap-2 outline-none *:pointer-events-auto">
      {isListOpen && <PlaceList tour={tour.filter((stop) => stop !== place)} onGo={goTo} />}
      <div className="flex max-w-full flex-col items-center gap-2 rounded-[10px] bg-black/70 p-2 text-white [&_*:focus-visible]:outline-white">
        <p aria-live="polite" className="px-2 text-center text-sm font-semibold">
          {message ?? (place ? `Near: ${place.name}` : "On campus")}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2">
          {BUTTONS.map((button) => (
            <HoldButton key={button.label} {...button} onHold={onHold} />
          ))}
          <button type="button" className={LIGHT} aria-expanded={isListOpen} onClick={() => setListOpen((isOpen) => !isOpen)}>
            Walk to…
          </button>
          {place && (
            <button type="button" className={LIGHT} onClick={() => onPhotos(place)}>
              See the photos
            </button>
          )}
          <button type="button" className={LIGHT} onClick={onExit}>
            Back to map
          </button>
        </div>
        <p className="px-2 text-center text-xs text-white/85">
          <span className="pointer-coarse:hidden">Click the floor to walk there, drag to look around. Keys: W A S D or arrows, Shift to run.</span>
          <span className="pointer-fine:hidden">Tap the floor to walk there, drag to look around.</span>
        </p>
      </div>
    </div>
  );
}
