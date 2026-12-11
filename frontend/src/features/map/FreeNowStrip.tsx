/** The answer to "where is an empty room, and for how long?" before anyone touches the 3D map. */
import { useMemo } from "react";
import { Link } from "react-router";

import type { RoomStatus } from "../../api/types";
import { StatusIcon } from "../../components/StatusBadge";
import type { RoomEntry } from "../../lib/rooms";
import { EMPTY_FILTERS, filterRooms, roomLabel } from "../../lib/rooms";
import { STATUS_META, displayState } from "../../lib/status";
import type { ViewMoment } from "../../lib/useCampusClock";

const SHOWN = 8;

type Props = {
  entries: readonly RoomEntry[];
  statuses: ReadonlyMap<number, RoomStatus>;
  view: ViewMoment;
  onSelect: (entry: RoomEntry) => void;
};

export function FreeNowStrip({ entries, statuses, view, onSelect }: Props) {
  // Free rooms come first, longest first; "probably free" ones only fill the rest, and look different.
  const rooms = useMemo(
    () => filterRooms(entries, statuses, { ...EMPTY_FILTERS, states: ["free", "probably_free"] }, view.time),
    [entries, statuses, view.time],
  );
  if (rooms.length === 0) return null;
  return (
    <section aria-label={view.isNow ? "Rooms without a class now" : `Rooms without a class at ${view.time}`} className="plate flex items-stretch overflow-hidden">
      <ul className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto p-2">
        {rooms.slice(0, SHOWN).map((entry) => {
          const status = statuses.get(entry.room.id);
          const meta = STATUS_META[displayState(status)];
          return (
            <li key={entry.room.id} className="shrink-0">
              <button
                type="button"
                className="flex items-center gap-2 rounded-[4px] border border-rule bg-paper px-2 py-1.5 text-left hover:bg-paper-2"
                onClick={() => onSelect(entry)}
              >
                <span className="grid size-6 place-items-center rounded-[3px]" style={{ background: meta.color, color: meta.ink }}>
                  <StatusIcon name={meta.icon} />
                </span>
                <span>
                  <span className="block font-mono text-sm font-semibold">{roomLabel(entry)}</span>
                  <span className="block text-xs text-ink-2">
                    {meta.label}
                    {status?.until && ` until ${status.until}`}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <Link to="/list" className="grid shrink-0 place-items-center border-l border-rule px-3 text-sm font-semibold hover:bg-paper-2">
        All rooms
      </Link>
    </section>
  );
}
