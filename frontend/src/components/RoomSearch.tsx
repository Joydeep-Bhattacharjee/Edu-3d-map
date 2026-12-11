import { useId, useMemo, useState } from "react";

import type { RoomStatus } from "../api/types";
import type { RoomEntry } from "../lib/rooms";
import { floorLabel, normalizeRoomQuery, roomLabel, searchRooms } from "../lib/rooms";
import { StatusIcon } from "./StatusBadge";
import { STATUS_META, displayState } from "../lib/status";

type Props = {
  entries: readonly RoomEntry[];
  statuses: ReadonlyMap<number, RoomStatus>;
  onSelect: (entry: RoomEntry) => void;
};

/** Accessible combobox: type "301", "R-301" or "AB1-301", arrow keys to move, Enter to go. */
export function RoomSearch({ entries, statuses, onSelect }: Props) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const listId = useId();
  const results = useMemo(() => searchRooms(entries, query), [entries, query]);
  const isOpen = results.length > 0;
  const hasNoMatch = !isOpen && entries.length > 0 && normalizeRoomQuery(query) !== "";

  const choose = (entry: RoomEntry) => {
    onSelect(entry);
    setQuery("");
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((i) => Math.min(i + 1, results.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (event.key === "Enter" && results[active]) {
      event.preventDefault();
      choose(results[active]);
    } else if (event.key === "Escape") {
      setQuery("");
    }
  };

  return (
    <div className="relative w-full sm:w-64">
      <label htmlFor={`${listId}-input`} className="sr-only">
        Find a room
      </label>
      <input
        id={`${listId}-input`}
        type="search"
        role="combobox"
        aria-expanded={isOpen}
        aria-controls={isOpen ? listId : undefined}
        aria-activedescendant={isOpen ? `${listId}-${active}` : undefined}
        aria-autocomplete="list"
        autoComplete="off"
        placeholder="Room, e.g. 301"
        className="field h-10 font-mono"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
        }}
        onKeyDown={onKeyDown}
      />
      <p role="status" className={hasNoMatch ? "plate absolute left-0 right-0 top-11 z-30 px-3 py-2 text-sm text-ink-2" : "sr-only"}>
        {hasNoMatch && `No room matches "${query.trim()}" on this campus.`}
      </p>
      {isOpen && (
        <ul id={listId} role="listbox" className="plate absolute left-0 right-0 top-11 z-30 max-h-80 overflow-auto py-1">
          {results.map((entry, index) => {
            const state = displayState(statuses.get(entry.room.id));
            return (
              <li
                key={entry.room.id}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={index === active}
                className={`flex cursor-pointer items-center gap-3 px-3 py-2 ${index === active ? "bg-paper-2" : ""}`}
                onMouseEnter={() => setActive(index)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(entry);
                }}
              >
                <span
                  className="grid size-5 place-items-center rounded-[3px]"
                  style={{ background: STATUS_META[state].color, color: STATUS_META[state].ink }}
                >
                  <StatusIcon name={STATUS_META[state].icon} className="size-3" />
                </span>
                <span className="font-mono font-semibold">{roomLabel(entry)}</span>
                <span className="truncate text-xs text-ink-3">
                  {floorLabel(entry.floor)} · {STATUS_META[state].label}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
