import { useState } from "react";

import { ROOM_STATES } from "../api/types";
import { STATUS_META } from "../lib/status";
import { StatusIcon } from "./StatusBadge";

export function Legend() {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <section aria-label="Status legend" className="plate max-w-[280px] text-sm">
      <button
        type="button"
        className="flex w-full items-center justify-between gap-3 px-3 py-2 font-semibold"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((v) => !v)}
      >
        <span className="flex items-center gap-1.5">
          {ROOM_STATES.map((state) => (
            <span
              key={state}
              className="grid size-5 place-items-center rounded-[3px]"
              style={{ background: STATUS_META[state].color, color: STATUS_META[state].ink }}
            >
              <StatusIcon name={STATUS_META[state].icon} className="size-3" />
            </span>
          ))}
        </span>
        <span>{isOpen ? "Hide key" : "Key"}</span>
      </button>
      {isOpen && (
        <ul className="space-y-2 border-t border-rule px-3 py-3">
          {ROOM_STATES.map((state) => (
            <li key={state} className="flex gap-2.5">
              <span
                className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-[3px]"
                style={{ background: STATUS_META[state].color, color: STATUS_META[state].ink }}
              >
                <StatusIcon name={STATUS_META[state].icon} className="size-3" />
              </span>
              <span>
                <span className="font-semibold">{STATUS_META[state].label}</span>
                <span className="block text-xs text-ink-2">{STATUS_META[state].help}</span>
              </span>
            </li>
          ))}
          <li className="border-t border-rule pt-2 text-xs text-ink-2">
            "Free" means no scheduled class. It never promises the room is empty.
          </li>
        </ul>
      )}
    </section>
  );
}
