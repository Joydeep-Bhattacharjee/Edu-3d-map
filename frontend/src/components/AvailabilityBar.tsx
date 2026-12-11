import type { ReactNode } from "react";

import { useSemesters } from "../api/hooks";
import { campusParts, formatDateLabel } from "../lib/time";
import { useMapStore } from "../store/mapStore";
import type { CampusView } from "../store/useCampusView";
import { TimePicker } from "./TimePicker";

type Props = Pick<CampusView, "calendar" | "availability" | "isFetching" | "problem" | "syncedAt" | "retry"> & { children?: ReactNode };

function problemText(problem: NonNullable<Props["problem"]>, syncedAt: number): string {
  if (problem === "failed") return "Room status could not be loaded. Check your connection.";
  const synced = campusParts(new Date(syncedAt));
  return `Cannot reach the server. Last synced ${formatDateLabel(synced.date)}, ${synced.time}.`;
}

/** Time picker, semester switch and the free-room count, shared by map and list views. */
export function AvailabilityBar({ calendar, availability, isFetching, problem, syncedAt, retry, children }: Props) {
  const semesters = useSemesters();
  const semesterId = useMapStore((s) => s.semesterId);
  const setSemester = useMapStore((s) => s.setSemester);
  // Another campus may follow its own calendar: its semesters say nothing about these rooms.
  const choices = (semesters.data ?? []).filter((s) => calendar === undefined || s.calendar === calendar);
  const chosen = choices.find((s) => s.id === semesterId);
  // With every status expired there is nothing to count: "0 free" would be a claim.
  const counts = availability && availability.rooms.length > 0 ? availability.counts : null;
  const loadingText = problem ? null : <span className="text-ink-3">Loading rooms…</span>;

  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-rule bg-paper px-3 py-2 sm:px-4">
      <TimePicker />
      <label className="sr-only" htmlFor="semester-select">
        Semester
      </label>
      <select
        id="semester-select"
        className="field h-10 w-auto max-w-[11rem]"
        value={semesterId ?? ""}
        onChange={(e) => setSemester(e.target.value ? Number(e.target.value) : null)}
      >
        <option value="">Current semester</option>
        {choices.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name} ({s.status})
          </option>
        ))}
      </select>
      <p className="flex items-baseline gap-2 text-sm" aria-live="polite">
        {counts === null ? (
          loadingText
        ) : (
          <>
            <span className="font-mono text-2xl font-semibold leading-none text-free">{counts.free}</span>
            <span>free</span>
            {counts.probably_free > 0 && (
              <>
                <span className="font-mono text-lg font-semibold leading-none text-probably-ink">+{counts.probably_free}</span>
                <span className="text-ink-2">probably</span>
              </>
            )}
          </>
        )}
      </p>
      {isFetching && <span className="sr-only">Updating</span>}
      {availability && !availability.semester && (
        <p className="text-sm text-ink-2">
          {chosen?.status === "archived"
            ? `${chosen.name} is archived. Pick a past date to see its routine.`
            : "No active semester for this date: rooms show Unknown."}
        </p>
      )}
      {problem && (
        <p role="alert" className="flex items-center gap-2 text-sm text-occupied">
          {problemText(problem, syncedAt)}
          <button type="button" className="btn btn-line h-8 px-2 text-xs" onClick={retry}>
            Try again
          </button>
        </p>
      )}
      <div className="ml-auto flex min-w-40 flex-1 items-center gap-2 empty:hidden sm:flex-none">{children}</div>
    </div>
  );
}
