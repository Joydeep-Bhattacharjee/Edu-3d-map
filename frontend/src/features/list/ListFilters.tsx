import type { Building, RoomState } from "../../api/types";
import { ROOM_STATES } from "../../api/types";
import { StatusIcon } from "../../components/StatusBadge";
import type { RoomFilters } from "../../lib/rooms";
import { EMPTY_FILTERS, floorLabel } from "../../lib/rooms";
import { STATUS_META } from "../../lib/status";

type Props = {
  filters: RoomFilters;
  buildings: readonly Building[];
  types: readonly string[];
  onChange: (filters: RoomFilters) => void;
};

const FREE_FOR_OPTIONS = [
  { minutes: 0, label: "Any length" },
  { minutes: 30, label: "30 min or more" },
  { minutes: 60, label: "1 h or more" },
  { minutes: 90, label: "1 h 30 or more" },
  { minutes: 120, label: "2 h or more" },
] as const;

function toggleState(states: readonly RoomState[], state: RoomState): RoomState[] {
  return states.includes(state) ? states.filter((s) => s !== state) : [...states, state];
}

export function ListFilters({ filters, buildings, types, onChange }: Props) {
  const update = (patch: Partial<RoomFilters>) => onChange({ ...filters, ...patch });
  const building = buildings.find((b) => b.id === filters.buildingId);
  const floors = building ? [...building.floors].sort((a, b) => a.level - b.level) : [];
  const isFiltered = JSON.stringify(filters) !== JSON.stringify(EMPTY_FILTERS);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Show status">
        {ROOM_STATES.map((state) => {
          const meta = STATUS_META[state];
          const isOn = filters.states.includes(state);
          return (
            <button
              key={state}
              type="button"
              aria-pressed={isOn}
              onClick={() => update({ states: toggleState(filters.states, state) })}
              className={`inline-flex h-9 items-center gap-1.5 rounded-[4px] border px-2.5 text-sm font-semibold transition-colors ${isOn ? "border-transparent" : "border-rule bg-paper hover:bg-paper-2"}`}
              style={isOn ? { background: meta.color, color: meta.ink } : undefined}
            >
              <StatusIcon name={meta.icon} className="size-3" />
              {meta.label}
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <label className="col-span-2 space-y-1 text-sm sm:col-span-1">
          <span className="eyebrow block">Room</span>
          <input
            type="search"
            className="field font-mono"
            placeholder="e.g. 301"
            autoComplete="off"
            value={filters.query}
            onChange={(e) => update({ query: e.target.value })}
          />
        </label>
        <label className="space-y-1 text-sm">
          <span className="eyebrow block">Building</span>
          <select
            className="field"
            value={filters.buildingId ?? ""}
            onChange={(e) => update({ buildingId: e.target.value ? Number(e.target.value) : null, level: null })}
          >
            <option value="">All buildings</option>
            {buildings.map((b) => (
              <option key={b.id} value={b.id}>
                {b.code} · {b.name}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-sm">
          <span className="eyebrow block">Floor</span>
          <select
            className="field"
            value={filters.level ?? ""}
            disabled={!building}
            onChange={(e) => update({ level: e.target.value === "" ? null : Number(e.target.value) })}
          >
            <option value="">{building ? "All floors" : "Pick a building"}</option>
            {floors.map((f) => (
              <option key={f.id} value={f.level}>
                {floorLabel(f)}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-sm">
          <span className="eyebrow block">Room type</span>
          <select className="field" value={filters.type ?? ""} onChange={(e) => update({ type: e.target.value || null })}>
            <option value="">All types</option>
            {types.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-sm">
          <span className="eyebrow block">Free for</span>
          <select
            className="field"
            value={filters.minFreeMinutes}
            onChange={(e) => update({ minFreeMinutes: Number(e.target.value) })}
          >
            {FREE_FOR_OPTIONS.map((o) => (
              <option key={o.minutes} value={o.minutes}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {isFiltered && (
        <button type="button" className="btn btn-ghost px-0 text-sm underline" onClick={() => onChange(EMPTY_FILTERS)}>
          Clear filters
        </button>
      )}
    </div>
  );
}
