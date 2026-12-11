import type { Ref } from "react";
import { Link } from "react-router";

import type { Building, Campus } from "../../api/types";
import { floorLabel } from "../../lib/rooms";
import type { FreeCounts } from "./labelPlacement";

type BreadcrumbProps = {
  campus: Campus;
  building: Building | undefined;
  floorName: string | null;
  onCampus: () => void;
};

export function Breadcrumb({ campus, building, floorName, onCampus }: BreadcrumbProps) {
  return (
    <nav aria-label="Map location" className="plate flex items-center gap-1 px-2 py-1.5 text-sm">
      <button type="button" onClick={onCampus} className="rounded px-1.5 py-0.5 font-semibold hover:bg-paper-2">
        {campus.name}
      </button>
      {building && (
        <>
          <span aria-hidden="true" className="text-ink-3">/</span>
          <span className="px-1.5 font-semibold">
            <span className="font-mono">{building.code}</span>
            <span className="hidden font-normal text-ink-2 sm:inline"> {building.name}</span>
          </span>
        </>
      )}
      {floorName && (
        <>
          <span aria-hidden="true" className="text-ink-3">/</span>
          <span className="px-1.5 text-ink-2" aria-current="location">
            {floorName}
          </span>
        </>
      )}
    </nav>
  );
}

type FloorStepperProps = {
  building: Building;
  floorId: number | null;
  freeByFloor: ReadonlyMap<number, FreeCounts | null>;
  onSelect: (floorId: number) => void;
};

function floorCountLabel(counts: FreeCounts | null): string {
  if (!counts) return "status unknown";
  const { free, probably } = counts;
  return probably > 0 ? `${free} free, ${probably} probably free` : `${free} free`;
}

/** Floors top to bottom, like a lift panel. Only the chosen floor is drawn in 3D. */
export function FloorStepper({ building, floorId, freeByFloor, onSelect }: FloorStepperProps) {
  const floors = [...building.floors].sort((a, b) => b.level - a.level);
  return (
    <div role="group" aria-label={`Floors of ${building.name}`} className="plate flex flex-col overflow-hidden">
      {floors.map((floor) => {
        const isActive = floor.id === floorId;
        const counts = freeByFloor.get(floor.id) ?? null;
        return (
          <button
            key={floor.id}
            type="button"
            aria-pressed={isActive}
            aria-label={`${floorLabel(floor)}, ${floor.rooms.length === 0 ? "no rooms listed yet" : floorCountLabel(counts)}`}
            onClick={() => onSelect(floor.id)}
            className={`flex min-w-14 items-center justify-between gap-2 border-b border-rule px-2.5 py-2 text-left last:border-b-0 ${isActive ? "bg-ink text-paper" : "hover:bg-paper-2"}`}
          >
            <span className="font-mono text-sm font-semibold">{floor.level === 0 ? "G" : floor.level}</span>
            <span className="flex flex-col items-end font-mono text-[11px] leading-tight" aria-hidden="true">
              <span className={isActive ? "text-[#7fd3a3]" : "text-free"}>{counts?.free ?? "–"}</span>
              {counts && counts.probably > 0 && <span className={isActive ? "text-[#f2c75c]" : "text-probably-ink"}>+{counts.probably}</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function SceneFallback({ reason }: { reason: string }) {
  return (
    <div className="grid h-full place-items-center p-6 text-center">
      <div className="max-w-sm space-y-3">
        <p className="text-lg font-semibold">The 3D map could not start</p>
        <p className="text-sm text-ink-2">{reason}</p>
        <div className="flex flex-wrap justify-center gap-2">
          <Link to="/list" className="btn btn-ink">
            Open the list view
          </Link>
          <button type="button" className="btn btn-line" onClick={() => window.location.reload()}>
            Reload
          </button>
        </div>
      </div>
    </div>
  );
}

type MapButtonsProps = {
  onReset: () => void;
  onZoom: (direction: 1 | -1) => void;
  /** Absent where the browser cannot show one element full screen, as on iPhones. */
  onFullScreen?: () => void;
  isFullScreen: boolean;
  /** Only a modelled campus has a flat view of its own. */
  onFlat?: () => void;
  isFlat: boolean;
  /** Clockwise (1), back (-1), or north up again (0). */
  onTurn: (direction: 1 | -1 | 0) => void;
  /** The scene turns it to point north. */
  needle: Ref<HTMLSpanElement>;
};

const MAP_BUTTON_SHAPE = "grid size-11 place-items-center";
const MAP_BUTTON = `${MAP_BUTTON_SHAPE} hover:bg-paper-2`;

function Icon({ path }: { path: string }) {
  return (
    <svg viewBox="0 0 20 20" className="size-5" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={path} />
    </svg>
  );
}

const HOME = "M3 9.5 10 3l7 6.5M5 8.5V17h10V8.5";
const EXPAND = "M3 8V3h5M12 3h5v5M17 12v5h-5M8 17H3v-5";
const SHRINK = "M8 3v5H3M17 8h-5V3M12 17v-5h5M3 12h5v5";
const CLOCKWISE = "M16 10a6 6 0 1 1-2-4.5M16 2.5v4h-4";
const ANTICLOCKWISE = "M4 10a6 6 0 1 0 2-4.5M4 2.5v4h4";

export function MapButtons({ onReset, onZoom, onFullScreen, isFullScreen, onFlat, isFlat, onTurn, needle }: MapButtonsProps) {
  const screenLabel = isFullScreen ? "Exit full screen" : "Full screen";
  const turnHint = isFlat ? "or drag with the right button, or twist two fingers" : "or drag the map";
  return (
    <div className="flex items-start gap-2">
      <div role="group" aria-label="Turn the map" className="plate pointer-events-auto flex flex-col divide-y divide-rule overflow-hidden">
        <button type="button" className={MAP_BUTTON} aria-label="Turn right" title={`Turn right (${turnHint})`} onClick={() => onTurn(1)}>
          <Icon path={CLOCKWISE} />
        </button>
        <button type="button" className={MAP_BUTTON} aria-label="North up" title="North up" onClick={() => onTurn(0)}>
          <span ref={needle} className="grid size-8 place-items-center" aria-hidden="true">
            <svg viewBox="0 0 20 28" className="h-8">
              <path d="M10 1l5 13H5z" className="fill-brand" />
              <path d="M10 27l5-13H5z" className="fill-ink-3" />
            </svg>
          </span>
        </button>
        <button type="button" className={MAP_BUTTON} aria-label="Turn left" title={`Turn left (${turnHint})`} onClick={() => onTurn(-1)}>
          <Icon path={ANTICLOCKWISE} />
        </button>
      </div>
      <div className="plate pointer-events-auto flex flex-col divide-y divide-rule overflow-hidden">
        {onFlat && (
          <button type="button" className={`${MAP_BUTTON_SHAPE} bg-brand text-base font-bold text-paper hover:bg-ink`} aria-label={isFlat ? "Show in 3D" : "Show flat map"} title={isFlat ? "Show in 3D" : "Show flat map"} onClick={onFlat}>
            {isFlat ? "3D" : "2D"}
          </button>
        )}
        <button type="button" className={MAP_BUTTON} aria-label="Reset view" title="Reset view" onClick={onReset}>
          <Icon path={HOME} />
        </button>
        <button type="button" className={MAP_BUTTON} aria-label="Zoom in" title="Zoom in" onClick={() => onZoom(1)}>
          <Icon path="M10 4v12M4 10h12" />
        </button>
        <button type="button" className={MAP_BUTTON} aria-label="Zoom out" title="Zoom out" onClick={() => onZoom(-1)}>
          <Icon path="M4 10h12" />
        </button>
        {onFullScreen && (
          <button type="button" className={MAP_BUTTON} aria-label={screenLabel} title={screenLabel} onClick={onFullScreen}>
            <Icon path={isFullScreen ? SHRINK : EXPAND} />
          </button>
        )}
      </div>
    </div>
  );
}
