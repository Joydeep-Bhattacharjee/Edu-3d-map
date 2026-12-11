import { useEffect, useRef } from "react";

import { useSchedule } from "../../api/hooks";
import type { Block, RoomStatus } from "../../api/types";
import { StatusBadge } from "../../components/StatusBadge";
import type { RoomEntry } from "../../lib/rooms";
import { floorLabel, roomLabel } from "../../lib/rooms";
import { STATUS_META, displayState, statusLine } from "../../lib/status";
import { formatDateLabel } from "../../lib/time";
import { useViewMoment } from "../../lib/useCampusClock";
import { DayTimeline } from "./DayTimeline";
import { ReportForm } from "./ReportForm";

type Props = {
  entry: RoomEntry;
  status: RoomStatus | undefined;
  /** The availability request failed: say so instead of "Loading" forever. */
  isStatusUnavailable?: boolean;
  semesterId: number | null;
  onClose: () => void;
};

const TYPING_TARGETS = new Set(["INPUT", "TEXTAREA", "SELECT"]);

/** Escape closes the panel, unless the user is typing or another widget handled the key. */
function isPanelEscape(event: KeyboardEvent): boolean {
  if (event.key !== "Escape" || event.defaultPrevented) return false;
  const target = event.target as HTMLElement | null;
  return !(target && (TYPING_TARGETS.has(target.tagName) || target.isContentEditable));
}

function ClassLine({ label, block }: { label: string; block: Block }) {
  const title = block.kind === "closure" ? (block.note ?? "Closed") : (block.course_code ?? "Booking");
  return (
    <div className="flex items-baseline justify-between gap-3 text-sm">
      <dt className="eyebrow">{label}</dt>
      <dd className="text-right">
        <span className="font-semibold">{title}</span>{" "}
        <span className="font-mono text-xs text-ink-2">
          {block.start}–{block.end}
        </span>
      </dd>
    </div>
  );
}

/** Room details: bottom sheet on phones, side panel on wider screens (PRD F1, F2). */
export function RoomPanel({ entry, status, isStatusUnavailable = false, semesterId, onClose }: Props) {
  const view = useViewMoment();
  const schedule = useSchedule(entry.room.id, view.date, semesterId);
  const heading = useRef<HTMLHeadingElement>(null);
  const label = roomLabel(entry);
  const state = displayState(status);
  const pendingText = isStatusUnavailable ? "Status could not be loaded" : "Loading status…";

  useEffect(() => {
    // Focus moves into the panel, and back to whatever opened it when the panel closes.
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    heading.current?.focus();
    return () => {
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isPanelEscape(event)) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <aside
      aria-labelledby="room-panel-title"
      className="plate absolute inset-x-0 bottom-0 z-20 max-h-[60%] overflow-y-auto rounded-b-none border-b-0 p-4 shadow-plate sm:inset-x-auto sm:inset-y-3 sm:right-3 sm:bottom-3 sm:max-h-none sm:w-[24rem] sm:rounded-b-[var(--radius-plate)] sm:border-b"
    >
      <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-rule sm:hidden" aria-hidden="true" />
      <header className="flex items-start justify-between gap-3">
        <div>
          <p className="eyebrow">
            {entry.building.name} · {floorLabel(entry.floor)}
          </p>
          <h2 id="room-panel-title" ref={heading} tabIndex={-1} className="font-mono text-3xl font-semibold outline-none">
            {label}
          </h2>
          <p className="text-sm text-ink-2">
            {entry.room.type}
            {entry.room.capacity ? ` · ${entry.room.capacity} seats` : ""}
          </p>
        </div>
        <button type="button" className="btn btn-ghost -mr-2 size-10 p-0" onClick={onClose} aria-label="Close room details">
          <svg viewBox="0 0 16 16" className="size-4" aria-hidden="true">
            <path d="m4 4 8 8M12 4l-8 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </button>
      </header>

      <section className="mt-4 space-y-2">
        {/* Only a change of state is read out. The visible line counts down every minute. */}
        <p role="status" className="sr-only">
          {status ? [STATUS_META[state].label, status.until && `until ${status.until}`].filter(Boolean).join(" ") : pendingText}
        </p>
        <StatusBadge state={state} size="lg" />
        <p className="text-lg font-semibold">{status ? statusLine(status, view.time) : pendingText}</p>
        {!(state === "probably_free" && status?.disputed) && <p className="text-sm text-ink-2">{STATUS_META[state].help}</p>}
        {status?.disputed && (
          <p className="rounded-[4px] border border-probably bg-probably/10 px-3 py-2 text-sm">
            Two routines disagree about this room. A moderator is checking.
          </p>
        )}
        {!view.isNow && (
          <p className="text-xs text-ink-3">
            Showing {formatDateLabel(view.date)} at {view.time}, campus time.
          </p>
        )}
      </section>

      {(status?.current || status?.next) && (
        <dl className="mt-4 space-y-1.5 border-t border-rule pt-3">
          {status.current && <ClassLine label="Now" block={status.current} />}
          {status.next && <ClassLine label="Next" block={status.next} />}
        </dl>
      )}

      <section className="mt-4 border-t border-rule pt-3" aria-labelledby="room-day-title">
        <h3 id="room-day-title" className="eyebrow mb-2">
          {formatDateLabel(view.date)}
        </h3>
        {schedule.data ? (
          <DayTimeline schedule={schedule.data} marker={view.time} isTrusted={state === "free"} />
        ) : schedule.isError ? (
          <p className="text-sm text-occupied">Could not load this room's day.</p>
        ) : (
          <p className="text-sm text-ink-3">Loading day…</p>
        )}
      </section>

      <p className="mt-4 text-xs text-ink-3">
        Based on published routines. "Free" means no scheduled class, not that the room is empty or unlocked.
      </p>
      <div className="mt-3 border-t border-rule pt-3">
        <ReportForm roomId={entry.room.id} roomLabel={label} />
      </div>
    </aside>
  );
}
