/** What approving an upload does to the routine the section already has (PRD F3). */
import type { RoutineChange } from "../../api/types";
import { WEEKDAYS } from "../../lib/time";

/** Half the routine gone is more often a PDF read badly, or the wrong one, than a new timetable. */
export function removesTooMuch(change: RoutineChange | null): boolean {
  return change !== null && change.removed.length > 0 && change.removed.length * 2 >= change.current;
}

type Props = { change: RoutineChange; roomLabels: ReadonlyMap<number, string> };

export function RoutineChangeNote({ change, roomLabels }: Props) {
  const { current, removed, open_conflicts: conflicts } = change;
  if (current === 0 && conflicts === 0) return null;
  return (
    <div role="note" className={`space-y-1 rounded-[4px] border px-3 py-2 text-sm ${removed.length ? "border-probably bg-probably/10" : "border-rule"}`}>
      {current > 0 && removed.length === 0 && <p>This section already has {current} published classes. All of them are in this routine.</p>}
      {removed.length > 0 && (
        <>
          <p>
            <strong>
              Approving removes {removed.length} of this section's {current} published classes.
            </strong>{" "}
            Their rooms can then show as free:
          </p>
          <ul className="max-h-48 overflow-y-auto font-mono text-xs">
            {removed.map((s) => (
              <li key={s.id}>
                {s.course_code} {WEEKDAYS[s.weekday]} {s.start_time}–{s.end_time} {roomLabels.get(s.room_id)}
              </li>
            ))}
          </ul>
        </>
      )}
      {conflicts > 0 && <p>It also closes {conflicts} open conflict{conflicts === 1 ? "" : "s"} from this section's earlier routine.</p>}
    </div>
  );
}
