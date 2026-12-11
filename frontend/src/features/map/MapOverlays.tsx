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
  if (!counts) return "status not loaded";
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
            aria-label={`${floorLabel(floor)}, ${floorCountLabel(counts)}`}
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
