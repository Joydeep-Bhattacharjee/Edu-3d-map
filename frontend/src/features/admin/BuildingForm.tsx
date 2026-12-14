/** A building: who uses it, how many floors, and where it stands on the 3D map. */
import { useState } from "react";
import type { FormEvent } from "react";

import type { BuildingInput } from "../../api/hooks";
import type { Building, Footprint } from "../../api/types";
import { ErrorLine } from "./ErrorLine";

const MAX_FLOORS = 40;
const PLACE_FIELDS: { key: keyof Footprint; label: string; min?: number }[] = [
  { key: "x", label: "East (m)" },
  { key: "z", label: "South (m)" },
  { key: "w", label: "Width (m)", min: 1 },
  { key: "d", label: "Depth (m)", min: 1 },
  { key: "rotation", label: "Turn (°)" },
  { key: "base", label: "Raised by (m)" },
];
/** Left empty, these count as 0. */
const OPTIONAL_PLACE_FIELDS = new Set<keyof Footprint>(["rotation", "base"]);
type PlaceDraft = Record<keyof Footprint, string>;

function placeDraft(footprint: Footprint | null | undefined): PlaceDraft {
  const text = (value: number | undefined) => (value === undefined ? "" : String(value));
  return { x: text(footprint?.x), z: text(footprint?.z), w: text(footprint?.w), d: text(footprint?.d), rotation: text(footprint?.rotation), base: text(footprint?.base) };
}

/** All of it or none: without a place the map arranges the building itself. */
function toFootprint(draft: PlaceDraft): Footprint | null {
  if ([draft.x, draft.z, draft.w, draft.d].every((v) => v === "")) return null;
  return { x: Number(draft.x), z: Number(draft.z), w: Number(draft.w), d: Number(draft.d), rotation: Number(draft.rotation), base: Number(draft.base) };
}

/** "cse, eee" → ["CSE", "EEE"]. */
export function parseDepartments(text: string): string[] {
  return [...new Set(text.split(",").map((d) => d.trim().toUpperCase()).filter(Boolean))];
}

type Props = {
  building?: Building;
  isBusy: boolean;
  error: unknown;
  onSubmit: (values: BuildingInput & { code: string }) => void;
  onCancel: () => void;
};

export function BuildingForm({ building, isBusy, error, onSubmit, onCancel }: Props) {
  const floorCount = building?.floors.length ?? 1;
  const [code, setCode] = useState(building?.code ?? "");
  const [name, setName] = useState(building?.name ?? "");
  const [departments, setDepartments] = useState(building?.departments.join(", ") ?? "");
  const [floors, setFloors] = useState(String(floorCount));
  const [modelUrl, setModelUrl] = useState(building?.model_url ?? "");
  const [place, setPlace] = useState(() => placeDraft(building?.footprint));
  const hasPlace = toFootprint(place) !== null;

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    onSubmit({
      code: code.trim(),
      name: name.trim(),
      departments: parseDepartments(departments),
      floors: Number(floors),
      footprint: toFootprint(place),
      model_url: modelUrl.trim() || null,
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="space-y-1 text-sm">
          <span className="block font-semibold">Code in routines</span>
          <input className="field font-mono uppercase" required maxLength={32} placeholder="AB1" disabled={Boolean(building)} value={code} onChange={(e) => setCode(e.target.value)} />
        </label>
        <label className="space-y-1 text-sm">
          <span className="block font-semibold">Name</span>
          <input className="field" required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="space-y-1 text-sm">
          <span className="block font-semibold">Departments that use it</span>
          <input className="field uppercase" placeholder="CSE, EEE" value={departments} onChange={(e) => setDepartments(e.target.value)} />
          <span className="block text-xs text-ink-2">Empty means every department. Rooms show as Free only when their routines are in.</span>
        </label>
        <label className="space-y-1 text-sm">
          <span className="block font-semibold">Floors, ground floor included</span>
          <input type="number" className="field" required min={building ? floorCount : 1} max={MAX_FLOORS} value={floors} onChange={(e) => setFloors(e.target.value)} />
          {building && <span className="block text-xs text-ink-2">Floors can be added, not removed.</span>}
        </label>
      </div>
      <details className="text-sm">
        <summary className="cursor-pointer font-semibold">Place on the 3D map</summary>
        <p className="mt-2 text-xs text-ink-2">Centre of the building in metres from the middle of the campus. Leave empty to let the map place it. Raised by: how far its ground floor stands above the ground.</p>
        <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {PLACE_FIELDS.map(({ key, label, min }) => (
            <label key={key} className="space-y-1">
              <span className="block font-semibold">{label}</span>
              <input type="number" step="any" min={min} className="field" required={hasPlace && !OPTIONAL_PLACE_FIELDS.has(key)} value={place[key]} onChange={(e) => setPlace((p) => ({ ...p, [key]: e.target.value }))} />
            </label>
          ))}
        </div>
        <label className="mt-2 block space-y-1">
          <span className="block font-semibold">Blender model (.glb), optional</span>
          <input className="field font-mono" maxLength={500} pattern="(https://|/(?!/)).*" title="Starts with https:// or /" placeholder="/models/ab1.glb" value={modelUrl} onChange={(e) => setModelUrl(e.target.value)} />
        </label>
      </details>
      <ErrorLine error={error} />
      <div className="flex gap-2">
        <button type="submit" className="btn btn-ink" disabled={isBusy}>
          {building ? "Save building" : "Add building"}
        </button>
        <button type="button" className="btn btn-line" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
