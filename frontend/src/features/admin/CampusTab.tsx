/** Campuses and their buildings (PRD F5). Rooms are on their own tab. */
import { useState } from "react";
import type { FormEvent } from "react";

import type { BuildingInput } from "../../api/hooks";
import { useCampuses, useCreateBuilding, useCreateCampus, usePatchBuilding, usePatchCampus } from "../../api/hooks";
import type { Building, Campus } from "../../api/types";
import { BuildingForm } from "./BuildingForm";
import { ErrorLine } from "./ErrorLine";

function BuildingRow({ building }: { building: Building }) {
  const patch = usePatchBuilding();
  const [isEditing, setEditing] = useState(false);
  const rooms = building.floors.reduce((sum, f) => sum + f.rooms.length, 0);
  const save = ({ code: _code, ...values }: BuildingInput & { code: string }) =>
    patch.mutate({ id: building.id, ...values }, { onSuccess: () => setEditing(false) });

  return (
    <li className="space-y-3 py-3">
      <div className="flex items-start justify-between gap-3">
        <p>
          <span className="font-mono font-semibold">{building.code}</span> {building.name}
          <span className="block text-xs text-ink-2">
            {building.floors.length} floors · {rooms} rooms · {building.departments.join(", ") || "every department"}
          </span>
          {building.is_placeholder && (
            <span className="block text-xs text-ink-2">
              <strong className="font-semibold">Placeholder.</strong> To enter the real campus, start from an empty database, as the README explains.
            </span>
          )}
        </p>
        {!isEditing && (
          <button type="button" className="btn btn-line h-9" aria-label={`Edit ${building.name}`} onClick={() => setEditing(true)}>
            Edit
          </button>
        )}
      </div>
      {isEditing && <BuildingForm building={building} isBusy={patch.isPending} error={patch.error} onSubmit={save} onCancel={() => setEditing(false)} />}
    </li>
  );
}

function CampusDetails({ campus }: { campus: Campus }) {
  const patch = usePatchCampus();
  const [name, setName] = useState(campus.name);
  const [calendar, setCalendar] = useState(campus.calendar);
  const isChanged = name !== campus.name || calendar !== campus.calendar;
  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    patch.mutate({ id: campus.id, name: name.trim(), calendar: calendar.trim() });
  };
  return (
    <form onSubmit={handleSubmit} className="space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex-1 space-y-1 text-sm">
          <span className="block font-semibold">Campus name</span>
          <input className="field" required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="space-y-1 text-sm">
          <span className="block font-semibold">Calendar</span>
          <input className="field font-mono" required maxLength={64} value={calendar} onChange={(e) => setCalendar(e.target.value)} />
        </label>
        {isChanged && (
          <button type="submit" className="btn btn-ink" disabled={patch.isPending}>
            Save campus
          </button>
        )}
      </div>
      <p className="text-xs text-ink-2">Campuses with the same calendar share their semesters.</p>
      <ErrorLine error={patch.error} />
    </form>
  );
}

function CampusCard({ campus }: { campus: Campus }) {
  const create = useCreateBuilding();
  const [isAdding, setAdding] = useState(false);
  return (
    <section className="plate space-y-3 p-4" aria-label={campus.name}>
      <CampusDetails campus={campus} />
      <ul className="divide-y divide-rule border-t border-rule">
        {campus.buildings.map((b) => (
          <BuildingRow key={b.id} building={b} />
        ))}
      </ul>
      {isAdding ? (
        <BuildingForm
          isBusy={create.isPending}
          error={create.error}
          onSubmit={(values) => create.mutate({ campus_id: campus.id, ...values }, { onSuccess: () => setAdding(false) })}
          onCancel={() => setAdding(false)}
        />
      ) : (
        <button type="button" className="btn btn-line" aria-label={`Add a building to ${campus.name}`} onClick={() => setAdding(true)}>
          Add building
        </button>
      )}
    </section>
  );
}

function NewCampus() {
  const create = useCreateCampus();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [calendar, setCalendar] = useState("default");
  const clear = () => {
    setName("");
    setSlug("");
  };
  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    create.mutate({ name: name.trim(), slug: slug.trim().toLowerCase(), calendar: calendar.trim() }, { onSuccess: clear });
  };
  return (
    <form onSubmit={handleSubmit} className="plate space-y-3 p-4">
      <h3 className="font-semibold">New campus</h3>
      <div className="grid gap-2 sm:grid-cols-3">
        <label className="space-y-1 text-sm">
          <span className="block font-semibold">Name</span>
          <input className="field" required maxLength={120} placeholder="Novus Campus" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="space-y-1 text-sm">
          <span className="block font-semibold">Short name for links</span>
          <input className="field font-mono" required maxLength={32} pattern="[A-Za-z0-9\-]+" title="Letters, digits and dashes" placeholder="novus" value={slug} onChange={(e) => setSlug(e.target.value)} />
        </label>
        <label className="space-y-1 text-sm">
          <span className="block font-semibold">Calendar of semesters</span>
          <input className="field font-mono" required maxLength={64} value={calendar} onChange={(e) => setCalendar(e.target.value)} />
        </label>
      </div>
      <ErrorLine error={create.error} />
      <button type="submit" className="btn btn-ink" disabled={create.isPending}>
        Create campus
      </button>
    </form>
  );
}

export function CampusTab() {
  const campuses = useCampuses();
  if (campuses.isPending) return <p className="text-sm text-ink-3">Loading campuses…</p>;
  return (
    <div className="space-y-4">
      <ErrorLine error={campuses.error} />
      {campuses.data?.map((c) => (
        <CampusCard key={c.id} campus={c} />
      ))}
      <NewCampus />
    </div>
  );
}
