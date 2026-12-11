/** 2D list of rooms (PRD F3): the keyboard and screen-reader path, and the fallback without WebGL. */
import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";

import type { RoomStatus } from "../../api/types";
import { AvailabilityBar } from "../../components/AvailabilityBar";
import { Legend } from "../../components/Legend";
import { StatusBadge } from "../../components/StatusBadge";
import type { RoomEntry, RoomFilters } from "../../lib/rooms";
import { EMPTY_FILTERS, filterRooms, floorLabel, roomLabel, roomTypes } from "../../lib/rooms";
import { displayState, statusLine } from "../../lib/status";
import { useMapStore } from "../../store/mapStore";
import { useCampusView } from "../../store/useCampusView";
import { RoomPanel } from "../room/RoomPanel";
import { ListFilters } from "./ListFilters";

const PAGE_SIZE = 60;

type RowProps = {
  entry: RoomEntry;
  status: RoomStatus | undefined;
  nowTime: string;
  canMap: boolean;
  onOpen: (entry: RoomEntry) => void;
  onMap: (entry: RoomEntry) => void;
};

function RoomState({ status }: { status: RoomStatus | undefined }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <StatusBadge state={displayState(status)} />
      {status?.disputed && <span className="text-xs font-semibold text-probably-ink">Disputed</span>}
    </span>
  );
}

function RoomRow({ entry, status, nowTime, canMap, onOpen, onMap }: RowProps) {
  return (
    <tr className="hover:bg-paper-2">
      <th scope="row" className="font-mono font-semibold">
        <button type="button" className="underline-offset-2 hover:underline" onClick={() => onOpen(entry)}>
          {roomLabel(entry)}
        </button>
      </th>
      <td>
        <RoomState status={status} />
      </td>
      <td>{status ? statusLine(status, nowTime) : "—"}</td>
      <td className="text-ink-2">{status?.current?.course_code ?? status?.next?.course_code ?? "—"}</td>
      <td className="text-ink-2">{floorLabel(entry.floor)}</td>
      <td className="text-ink-2">{entry.room.type}</td>
      <td className="text-right">
        {canMap && (
          <button type="button" className="btn btn-line h-8 px-2 text-xs" onClick={() => onMap(entry)}>
            On map
          </button>
        )}
      </td>
    </tr>
  );
}

function RoomCard({ entry, status, nowTime, onOpen }: Omit<RowProps, "canMap" | "onMap">) {
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(entry)}
        className="plate flex w-full items-center justify-between gap-3 p-3 text-left hover:bg-paper-2"
      >
        <span>
          <span className="block font-mono text-lg font-semibold">{roomLabel(entry)}</span>
          <span className="block text-sm text-ink-2">{status ? statusLine(status, nowTime) : "Status not loaded"}</span>
          <span className="block text-xs text-ink-3">
            {floorLabel(entry.floor)} · {entry.room.type}
          </span>
        </span>
        <RoomState status={status} />
      </button>
    </li>
  );
}

export function ListView() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const isWebGLFallback = params.get("fallback") === "webgl";
  const campusSlug = useMapStore((s) => s.campus);
  const roomId = useMapStore((s) => s.roomId);
  const focusRoom = useMapStore((s) => s.focusRoom);
  const selectRoom = useMapStore((s) => s.selectRoom);
  // Filters belong to one campus: a building picked on Main means nothing on Novus.
  const [filterState, setFilterState] = useState({ campus: campusSlug, filters: EMPTY_FILTERS });
  const filters = filterState.campus === campusSlug ? filterState.filters : EMPTY_FILTERS;
  const [limit, setLimit] = useState(PAGE_SIZE);
  const { campus, campusFailed, entries, statuses, ...shown } = useCampusView();
  const nowTime = shown.view.time;
  const types = useMemo(() => roomTypes(entries), [entries]);
  const rows = useMemo(() => filterRooms(entries, statuses, filters, nowTime), [entries, statuses, filters, nowTime]);
  const selected = entries.find((e) => e.room.id === roomId);

  const open = (e: RoomEntry) => focusRoom({ buildingId: e.building.id, floorId: e.floor.id, roomId: e.room.id });
  const showOnMap = (e: RoomEntry) => {
    open(e);
    navigate("/");
  };
  const changeFilters = (next: RoomFilters) => {
    setFilterState({ campus: campusSlug, filters: next });
    setLimit(PAGE_SIZE);
  };

  return (
    <div className="flex h-full flex-col">
      <AvailabilityBar {...shown} />
      <div className="relative min-h-0 flex-1">
        <div className="h-full overflow-y-auto">
        <div className="mx-auto max-w-6xl space-y-4 p-3 sm:p-6">
          {isWebGLFallback && (
            <p className="rounded-[4px] border border-rule bg-paper-2 px-3 py-2 text-sm" role="status">
              Your browser cannot show the 3D map, so rooms are listed here instead.
            </p>
          )}
          <header className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="eyebrow">{campus?.name ?? "Campus"}</p>
              <h1 className="text-2xl font-semibold">Rooms</h1>
            </div>
            <Legend />
          </header>

          <ListFilters filters={filters} buildings={campus?.buildings ?? []} types={types} onChange={changeFilters} />

          <p className="text-sm text-ink-2" aria-live="polite">
            {campusFailed
              ? "Campus data could not be loaded. Check your connection."
              : `${rows.length} room${rows.length === 1 ? "" : "s"}`}
          </p>

          <table className="data-table hidden w-full md:table">
            <caption className="sr-only">Rooms and their status, free rooms first</caption>
            <thead>
              <tr>
                <th scope="col">Room</th>
                <th scope="col">Status</th>
                <th scope="col">Details</th>
                <th scope="col">Class</th>
                <th scope="col">Floor</th>
                <th scope="col">Type</th>
                <th scope="col">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, limit).map((entry) => (
                <RoomRow
                  key={entry.room.id}
                  entry={entry}
                  status={statuses.get(entry.room.id)}
                  nowTime={nowTime}
                  canMap={!isWebGLFallback}
                  onOpen={open}
                  onMap={showOnMap}
                />
              ))}
            </tbody>
          </table>

          <ul className="space-y-2 md:hidden">
            {rows.slice(0, limit).map((entry) => (
              <RoomCard key={entry.room.id} entry={entry} status={statuses.get(entry.room.id)} nowTime={nowTime} onOpen={open} />
            ))}
          </ul>

          {rows.length > limit && (
            <button type="button" className="btn btn-line w-full" onClick={() => setLimit((n) => n + PAGE_SIZE)}>
              Show {Math.min(PAGE_SIZE, rows.length - limit)} more
            </button>
          )}
        </div>
        </div>

        {selected && (
          <RoomPanel
            key={selected.room.id}
            entry={selected}
            status={statuses.get(selected.room.id)}
            isStatusUnavailable={shown.problem !== null}
            semesterId={shown.semesterId}
            onClose={() => selectRoom(null)}
          />
        )}
      </div>
    </div>
  );
}
