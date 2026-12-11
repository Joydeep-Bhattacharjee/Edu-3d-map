import type { KeyboardEvent } from "react";
import { useEffect, useId, useRef, useState } from "react";

import { useViewMoment } from "../lib/useCampusClock";
import { campusParts, formatDateLabel } from "../lib/time";
import { useMapStore } from "../store/mapStore";

/** "Now", or any day and time in campus time (PRD F2). */
export function TimePicker() {
  const view = useViewMoment();
  const setMoment = useMapStore((s) => s.setMoment);
  const [isOpen, setIsOpen] = useState(false);
  const [draft, setDraft] = useState({ date: view.date, time: view.time });
  const panelId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (isOpen) panelRef.current?.querySelector("input")?.focus();
  }, [isOpen]);

  const close = () => {
    setIsOpen(false);
    triggerRef.current?.focus();
  };
  const closeOnEscape = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || !isOpen) return;
    event.preventDefault(); // handled here: the room panel must stay open
    close();
  };

  const open = () => {
    setDraft({ date: view.date, time: view.time });
    setIsOpen(true);
  };
  const apply = () => {
    setMoment({ ...draft });
    close();
  };
  const useNow = () => {
    setMoment(null);
    close();
  };
  const label = view.isNow ? "Now" : formatDateLabel(view.date);

  return (
    <div className="relative" onKeyDown={closeOnEscape}>
      <button
        ref={triggerRef}
        type="button"
        className={`btn h-10 border ${view.isNow ? "border-rule bg-paper" : "border-ink bg-ink text-paper"}`}
        aria-expanded={isOpen}
        aria-controls={isOpen ? panelId : undefined}
        onClick={() => (isOpen ? setIsOpen(false) : open())}
      >
        <span>{label}</span>
        <span className="font-mono">{view.time}</span>
        <span className="sr-only">, change the time shown</span>
      </button>
      {isOpen && (
        <div
          id={panelId}
          ref={panelRef}
          role="dialog"
          aria-label="Choose day and time"
          className="plate absolute left-0 top-12 z-30 w-[min(320px,calc(100vw-2rem))] space-y-3 p-4"
        >
          <p className="eyebrow">Campus time (Asia/Dhaka)</p>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-sm font-medium">
              Day
              <input
                type="date"
                className="field mt-1 font-mono"
                value={draft.date}
                onChange={(e) => setDraft((d) => ({ ...d, date: e.target.value }))}
              />
            </label>
            <label className="text-sm font-medium">
              Time
              <input
                type="time"
                step={300}
                className="field mt-1 font-mono"
                value={draft.time}
                onChange={(e) => setDraft((d) => ({ ...d, time: e.target.value }))}
              />
            </label>
          </div>
          <div className="flex gap-2">
            <button type="button" className="btn btn-ink flex-1" disabled={!draft.date || !draft.time} onClick={apply}>
              Show this time
            </button>
            <button type="button" className="btn btn-line" onClick={useNow}>
              Now
            </button>
          </div>
          <p className="text-xs text-ink-3">It is {campusParts(new Date()).time} on campus.</p>
        </div>
      )}
    </div>
  );
}
