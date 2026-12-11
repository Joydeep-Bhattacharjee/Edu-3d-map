import type { RoutineClass, RoutineDay as Day } from "../../api/types";
import { formatDateLabel } from "../../lib/time";

/** What a student has to know before walking to the room. */
function warningFor(c: RoutineClass): string | null {
  if (c.cancelled) return "Cancelled";
  if (c.room_closed) return "The room is closed. Ask where the class is.";
  if (c.kind === "makeup") return "Makeup class. Check that it is for your section.";
  if (c.disputed) return "Another routine claims this room. A moderator is checking.";
  return null;
}

type Props = {
  day: Day;
  isToday: boolean;
  /** "HH:MM" on campus, to dim what is over today. */
  now: string;
  roomLabels: ReadonlyMap<number, string>;
  onRoom: (roomId: number) => void;
};

export function RoutineDay({ day, isToday, now, roomLabels, onRoom }: Props) {
  const classes = day.closed_reason ? [] : day.classes;
  return (
    <section aria-labelledby={`day-${day.on_date}`} className="grid gap-x-6 gap-y-2 border-t border-rule py-4 sm:grid-cols-[8rem_1fr]">
      <h2 id={`day-${day.on_date}`} className={`font-semibold ${isToday ? "" : "text-ink-2"}`}>
        {isToday && <span className="block text-lg">Today</span>}
        {formatDateLabel(day.on_date)}
      </h2>
      {classes.length === 0 ? (
        <p className="text-sm text-ink-2">{day.closed_reason ?? "No classes"}</p>
      ) : (
        <ul className="space-y-2">
          {classes.map((c) => {
            const warning = warningFor(c);
            const isOver = isToday && c.end <= now;
            return (
              <li
                key={`${c.kind}-${c.session_id}-${c.override_id}-${c.start}`}
                className={`grid grid-cols-[6.5rem_1fr_auto] items-baseline gap-x-3 ${isOver ? "text-ink-3" : ""}`}
              >
                <span className="font-mono text-sm">
                  {c.start}–{c.end}
                </span>
                <span className={`font-semibold ${c.cancelled ? "line-through" : ""}`}>{c.course_code ?? "Class"}</span>
                <button type="button" className="btn btn-line h-9 px-2 font-mono text-sm" onClick={() => onRoom(c.room_id)}>
                  {roomLabels.get(c.room_id) ?? "Room"}
                  <span className="sr-only">, show on the map</span>
                </button>
                {warning && <span className="col-span-2 col-start-2 text-sm text-probably-ink">{warning}</span>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
