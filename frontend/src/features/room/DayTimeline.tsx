import type { Block, Schedule } from "../../api/types";
import { toMinutes } from "../../lib/time";

type Props = {
  schedule: Schedule;
  /** "HH:MM" marker for the moment being viewed. */
  marker: string;
  /** The building's routine data is complete enough to say "no classes". */
  isTrusted: boolean;
};

const DEFAULT_OPEN = "08:00";
const DEFAULT_CLOSE = "18:00";

const KIND_STYLE: Record<Block["kind"], string> = {
  class: "bg-occupied text-white",
  makeup: "bg-occupied text-white ring-2 ring-inset ring-ink",
  booking: "bg-occupied/80 text-white",
  closure: "bg-closed text-white",
};

const KIND_LABEL: Record<Block["kind"], string> = {
  class: "Class",
  makeup: "Makeup class",
  booking: "Booking",
  closure: "Closed",
};

function blockTitle(block: Block): string {
  if (block.kind === "closure") return block.note ?? "Closed";
  return block.course_code ?? KIND_LABEL[block.kind];
}

/** The room's day as a horizontal bar, plus the same blocks as a readable list. */
export function DayTimeline({ schedule, marker, isTrusted }: Props) {
  const open = schedule.opens_at ?? DEFAULT_OPEN;
  const close = schedule.closes_at ?? DEFAULT_CLOSE;
  const start = toMinutes(open);
  const span = Math.max(60, toMinutes(close) - start);
  const pct = (hhmm: string) => `${Math.min(100, Math.max(0, ((toMinutes(hhmm) - start) / span) * 100))}%`;
  const markerMinutes = toMinutes(marker);
  const showMarker = markerMinutes >= start && markerMinutes <= start + span;
  const active = schedule.blocks.filter((b) => !b.cancelled);

  if (schedule.closed_reason) {
    return <p className="rounded-[4px] bg-paper-2 px-3 py-2 text-sm">Closed all day: {schedule.closed_reason}</p>;
  }

  return (
    <div className="space-y-3">
      <div className="relative h-9 overflow-hidden rounded-[4px] border border-rule bg-[repeating-linear-gradient(90deg,var(--color-paper-2)_0_1px,transparent_1px_10%)]">
        {active.map((block) => (
          <div
            key={`${block.kind}-${block.start}-${block.session_id ?? block.override_id}`}
            className={`absolute inset-y-1 rounded-[3px] ${KIND_STYLE[block.kind]}`}
            style={{ left: pct(block.start), width: `calc(${pct(block.end)} - ${pct(block.start)})` }}
            title={`${block.start}–${block.end} ${blockTitle(block)}`}
          />
        ))}
        {showMarker && (
          <div className="absolute inset-y-0 w-0.5 bg-focus" style={{ left: pct(marker) }} aria-hidden="true" />
        )}
      </div>
      <div className="flex justify-between font-mono text-[11px] text-ink-3" aria-hidden="true">
        <span>{open}</span>
        <span>{close}</span>
      </div>

      {schedule.blocks.length === 0 ? (
        <p className="text-sm text-ink-2">
          {isTrusted ? "No classes scheduled on this day." : "No classes on record for this day. Some routines may be missing."}
        </p>
      ) : (
        <ol className="divide-y divide-rule text-sm">
          {schedule.blocks.map((block) => (
            <li
              key={`${block.kind}-${block.start}-${block.session_id ?? block.override_id}-row`}
              className={`flex items-baseline gap-3 py-1.5 ${block.cancelled ? "text-ink-3 line-through" : ""}`}
            >
              <span className="font-mono text-xs whitespace-nowrap">
                {block.start}–{block.end}
              </span>
              <span className="font-semibold">{blockTitle(block)}</span>
              <span className="text-xs text-ink-2">
                {block.cancelled ? "Cancelled" : block.kind !== "class" ? KIND_LABEL[block.kind] : ""}
                {block.disputed && " · Disputed"}
              </span>
              {block.teacher && <span className="ml-auto truncate text-xs text-ink-2">{block.teacher}</span>}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
