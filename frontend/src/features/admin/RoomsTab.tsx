/** Rooms and aliases (PRD F5): fix room details and teach the parser local room names. */
import { useMemo, useState } from "react";
import type { FormEvent } from "react";

import { errorMessage } from "../../api/client";
import { useAddAlias, useAliases, useCampuses, useCreateRoom, useDeleteRoom, usePatchRoom, useRemoveAlias } from "../../api/hooks";
import type { Building, Campus, Room } from "../../api/types";
import { ConfirmButton } from "../../components/ConfirmButton";
import { flattenCampus, floorLabel, roomLabel } from "../../lib/rooms";

const capacityText = (room: Room) => (room.capacity === null ? "" : String(room.capacity));

function RoomRow({ room }: { room: Room }) {
  const patch = usePatchRoom();
  const remove = useDeleteRoom();
  const failure = patch.error ?? remove.error;
  const [code, setCode] = useState(room.code);
  const [type, setType] = useState(room.type);
  const [capacity, setCapacity] = useState(capacityText(room));
  const isChanged = code.trim().toUpperCase() !== room.code || type !== room.type || capacity !== capacityText(room);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    patch.mutate({ id: room.id, code: code.trim(), type: type.trim(), capacity: capacity === "" ? null : Number(capacity) });
  };

  return (
    <tr>
      <th scope="row" className="font-mono">
        {room.code}
      </th>
      <td className="font-mono text-xs text-ink-3">{room.mesh_name}</td>
      <td>
        <form onSubmit={handleSubmit} className="flex flex-wrap items-center gap-2">
          <input
            aria-label={`Code of ${room.code}`}
            className="field h-8 w-24 font-mono uppercase"
            maxLength={32}
            required
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          <input
            aria-label={`Type of ${room.code}`}
            className="field h-8 w-32"
            maxLength={32}
            required
            value={type}
            onChange={(e) => setType(e.target.value)}
          />
          <input
            aria-label={`Seats in ${room.code}`}
            type="number"
            min={0}
            max={2000}
            className="field h-8 w-20"
            value={capacity}
            onChange={(e) => setCapacity(e.target.value)}
          />
          {isChanged && (
            <button type="submit" className="btn btn-ink h-8 px-2 text-xs" disabled={patch.isPending}>
              Save
            </button>
          )}
          {failure && <span className="text-xs text-occupied" role="alert">{errorMessage(failure)}</span>}
        </form>
      </td>
      <td>
        <ConfirmButton
          label="Delete"
          question={`Delete room ${room.code}? Only for a room that was entered by mistake.`}
          confirmLabel="Delete it"
          className="btn btn-ghost h-8 px-2 text-xs"
          isBusy={remove.isPending}
          onConfirm={() => remove.mutate(room.id)}
        />
      </td>
    </tr>
  );
}

function AddRoom({ building }: { building: Building }) {
  const create = useCreateRoom();
  const [floorId, setFloorId] = useState(building.floors[0]?.id ?? 0);
  const [code, setCode] = useState("");
  const [type, setType] = useState("classroom");

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    create.mutate({ floor_id: floorId, code: code.trim(), type: type.trim(), capacity: null }, { onSuccess: () => setCode("") });
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-wrap items-end gap-2">
      <label className="space-y-1 text-sm">
        <span className="block font-semibold">Floor</span>
        <select className="field h-9 w-auto" value={floorId} onChange={(e) => setFloorId(Number(e.target.value))}>
          {building.floors.map((f) => (
            <option key={f.id} value={f.id}>
              {floorLabel(f)}
            </option>
          ))}
        </select>
      </label>
      <label className="space-y-1 text-sm">
        <span className="block font-semibold">Code</span>
        <input className="field h-9 w-24 font-mono" required maxLength={32} value={code} onChange={(e) => setCode(e.target.value)} />
      </label>
      <label className="space-y-1 text-sm">
        <span className="block font-semibold">Type</span>
        <input className="field h-9 w-32" required maxLength={32} value={type} onChange={(e) => setType(e.target.value)} />
      </label>
      <button type="submit" className="btn btn-line h-9" disabled={create.isPending}>
        Add room
      </button>
      {create.isError && <span className="text-sm text-occupied">{errorMessage(create.error)}</span>}
    </form>
  );
}

function Aliases({ campus }: { campus: Campus }) {
  const aliases = useAliases(campus.id);
  const add = useAddAlias();
  const remove = useRemoveAlias();
  const entries = useMemo(() => flattenCampus(campus), [campus]);
  const labels = useMemo(() => new Map(entries.map((e) => [e.room.id, roomLabel(e)])), [entries]);
  const [alias, setAlias] = useState("");
  const [roomId, setRoomId] = useState<number | null>(null);
  const failure = add.error ?? remove.error;

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (roomId === null) return;
    add.mutate({ campus_id: campus.id, alias: alias.trim(), room_id: roomId }, { onSuccess: () => setAlias("") });
  };

  return (
    <section aria-labelledby="aliases-title" className="space-y-3">
      <h3 id="aliases-title" className="font-semibold">
        Room aliases on {campus.name}
      </h3>
      <p className="text-sm text-ink-2">
        Names that routines use for a room, like "LAB1" or "Old 301". Matching ignores spaces and dashes.
      </p>
      <form onSubmit={handleSubmit} className="flex flex-wrap items-end gap-2">
        <label className="space-y-1 text-sm">
          <span className="block font-semibold">Alias</span>
          <input className="field h-9 w-36 font-mono" required maxLength={32} value={alias} onChange={(e) => setAlias(e.target.value)} />
        </label>
        <label className="space-y-1 text-sm">
          <span className="block font-semibold">Room</span>
          <select
            className="field h-9 w-auto font-mono"
            required
            value={roomId ?? ""}
            onChange={(e) => setRoomId(e.target.value ? Number(e.target.value) : null)}
          >
            <option value="">Pick a room</option>
            {entries.map((e) => (
              <option key={e.room.id} value={e.room.id}>
                {roomLabel(e)}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="btn btn-ink h-9" disabled={add.isPending || roomId === null}>
          Add alias
        </button>
      </form>
      {failure && <p className="text-sm text-occupied">{errorMessage(failure)}</p>}
      <ul className="flex flex-wrap gap-2">
        {aliases.data?.map((a) => (
          <li key={a.alias} className="flex items-center gap-2 rounded-[4px] border border-rule px-2 py-1 font-mono text-sm">
            {a.alias} → {labels.get(a.room_id) ?? a.room_id}
            <button
              type="button"
              className="px-1 text-ink-3 hover:text-occupied"
              aria-label={`Remove alias ${a.alias}`}
              disabled={remove.isPending}
              onClick={() => remove.mutate({ campus_id: campus.id, alias: a.alias })}
            >
              ×
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function FloorRooms({ building }: { building: Building }) {
  const floors = [...building.floors].sort((a, b) => a.level - b.level);
  return (
    <section className="space-y-3">
      <AddRoom building={building} />
      {floors.map((floor) => (
        <details key={floor.id} className="plate p-3" tabIndex={-1}>
          <summary className="cursor-pointer font-semibold">
            {floorLabel(floor)} <span className="font-normal text-ink-3">· {floor.rooms.length} rooms</span>
          </summary>
          <table className="data-table mt-2 w-full">
            <thead>
              <tr>
                <th scope="col">Room</th>
                <th scope="col">3D mesh</th>
                <th scope="col">Code, type and seats</th>
                <th scope="col">
                  <span className="sr-only">Delete</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {floor.rooms.map((room) => (
                <RoomRow key={room.id} room={room} />
              ))}
            </tbody>
          </table>
        </details>
      ))}
    </section>
  );
}

export function RoomsTab() {
  const campuses = useCampuses();
  const [campusId, setCampusId] = useState<number | null>(null);
  const [buildingId, setBuildingId] = useState<number | null>(null);
  const campus = campuses.data?.find((c) => c.id === campusId) ?? campuses.data?.[0];
  const building = campus?.buildings.find((b) => b.id === buildingId) ?? campus?.buildings[0];

  if (campuses.isPending) return <p className="text-sm text-ink-3">Loading rooms…</p>;
  if (!campus) return <p className="text-sm text-ink-2">No campuses yet.</p>;

  const changeCampus = (id: number) => {
    setCampusId(id);
    setBuildingId(null);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        <select aria-label="Campus" className="field h-9 w-auto" value={campus.id} onChange={(e) => changeCampus(Number(e.target.value))}>
          {campuses.data?.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Building"
          className="field h-9 w-auto"
          value={building?.id ?? ""}
          onChange={(e) => setBuildingId(Number(e.target.value))}
        >
          {campus.buildings.map((b) => (
            <option key={b.id} value={b.id}>
              {b.code} · {b.name}
            </option>
          ))}
        </select>
      </div>
      {building && <FloorRooms key={building.id} building={building} />}
      <Aliases key={campus.id} campus={campus} />
    </div>
  );
}
