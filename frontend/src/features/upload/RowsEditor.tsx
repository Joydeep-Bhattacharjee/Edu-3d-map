/** Parse preview (PRD F3 step 4): every row is editable, and rows with problems are flagged. */
import { useState } from "react";

import type { ParsedFields, ParsedRow, RowFields, RowIssue } from "../../api/types";
import { WEEKDAYS } from "../../lib/time";

export type RowDraft = ParsedFields & { key: string; id?: number; issue: RowIssue | null; raw_text: string };

export const ISSUE_TEXT: Record<RowIssue, string> = {
  missing_field: "Course code is missing",
  invalid_day: "Pick a day",
  invalid_time: "Check the start and end time",
  unmatched_room: "Room not recognised: use a code like AB1-301",
  ambiguous_room: "More than one building has this room. Pick the right one.",
  room_inferred: "Other buildings have this room number too. Chosen by department: check the building.",
  outside_hours: "Outside opening hours. Check the start time: AM or PM?",
  other_section: "The routine names another section here. Remove the row if it is not yours.",
  conflict: "Clashes with a published class. A moderator will decide.",
  conflict_rejected: "A moderator kept the existing class for this slot",
  superseded: "Replaced by a newer routine of this section",
};

const BLOCKING: readonly RowIssue[] = ["missing_field", "invalid_day", "invalid_time", "unmatched_room", "ambiguous_room"];

export function isBlocking(issue: RowIssue | null): boolean {
  return issue !== null && BLOCKING.includes(issue);
}

let draftCounter = 0;
const nextKey = () => `new-${++draftCounter}`;

export function draftsFrom(rows: readonly ParsedRow[]): RowDraft[] {
  return rows.map((r) => ({ ...r.fields, key: `row-${r.id}`, id: r.id, issue: r.issue, raw_text: r.raw_text }));
}

export function emptyDraft(): RowDraft {
  return {
    key: nextKey(),
    weekday: null,
    start: null,
    end: null,
    course_code: null,
    section: null,
    room_text: null,
    room_id: null,
    room_candidates: [],
    teacher: null,
    issue: null,
    raw_text: "",
  };
}

/** Strip UI-only fields; a changed room text clears room_id so the API resolves it again. */
export function toPatchRow({
  key: _key,
  issue: _issue,
  raw_text: _raw,
  room_candidates: _candidates,
  ...fields
}: RowDraft): RowFields & { id?: number } {
  return fields;
}

type RoomChoicesProps = {
  rowLabel: string;
  candidates: readonly number[];
  roomLabels: ReadonlyMap<number, string>;
  onPick: (roomId: number) => void;
};

/** "303" is in two buildings: one tap picks the building. */
function RoomChoices({ rowLabel, candidates, roomLabels, onPick }: RoomChoicesProps) {
  return (
    <span className="mt-1 flex flex-wrap gap-1" role="group" aria-label={`${rowLabel}: which room?`}>
      {candidates.map((id) => (
        <button key={id} type="button" className="btn btn-line min-h-8 px-2 font-mono text-xs" onClick={() => onPick(id)}>
          {roomLabels.get(id) ?? `Room ${id}`}
        </button>
      ))}
    </span>
  );
}

type Props = {
  initial: RowDraft[];
  roomLabels: ReadonlyMap<number, string>;
  roomOptions: readonly string[];
  isSaving: boolean;
  onSave: (rows: RowDraft[], submit: boolean) => void;
};

const blank = (value: string) => (value.trim() === "" ? null : value);

export function RowsEditor({ initial, roomLabels, roomOptions, isSaving, onSave }: Props) {
  const [rows, setRows] = useState<RowDraft[]>(initial);
  const [isDirty, setDirty] = useState(false);
  const issueCount = rows.filter((r) => isBlocking(r.issue)).length;

  const patch = (key: string, change: Partial<RowDraft>) => {
    setRows((current) => current.map((r) => (r.key === key ? { ...r, ...change } : r)));
    setDirty(true);
  };
  const remove = (key: string) => {
    setRows((current) => current.filter((r) => r.key !== key));
    setDirty(true);
  };
  const add = () => {
    setRows((current) => [...current, emptyDraft()]);
    setDirty(true);
  };

  return (
    <div className="space-y-3">
      <datalist id="room-options">
        {roomOptions.map((label) => (
          <option key={label} value={label} />
        ))}
      </datalist>

      <div className="overflow-x-auto rounded-[4px] border border-rule">
        <table className="data-table min-w-[56rem] w-full">
          <caption className="sr-only">Class rows read from the routine</caption>
          <thead>
            <tr>
              <th scope="col">Day</th>
              <th scope="col">Start</th>
              <th scope="col">End</th>
              <th scope="col">Course</th>
              <th scope="col">Section</th>
              <th scope="col">Room</th>
              <th scope="col">Teacher</th>
              <th scope="col">
                <span className="sr-only">Remove</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => {
              const flagged = isBlocking(row.issue);
              const label = `Row ${index + 1}`;
              return (
                <tr key={row.key} className={flagged ? "bg-occupied/8" : row.issue ? "bg-probably/10" : undefined}>
                  <td>
                    <select
                      aria-label={`${label} day`}
                      className="field h-9 min-w-22"
                      value={row.weekday ?? ""}
                      onChange={(e) => patch(row.key, { weekday: e.target.value === "" ? null : Number(e.target.value) })}
                    >
                      <option value="">—</option>
                      {WEEKDAYS.map((d, i) => (
                        <option key={d} value={i}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <input
                      aria-label={`${label} start`}
                      type="time"
                      className="field h-9"
                      value={row.start ?? ""}
                      onChange={(e) => patch(row.key, { start: blank(e.target.value) })}
                    />
                  </td>
                  <td>
                    <input
                      aria-label={`${label} end`}
                      type="time"
                      className="field h-9"
                      value={row.end ?? ""}
                      onChange={(e) => patch(row.key, { end: blank(e.target.value) })}
                    />
                  </td>
                  <td>
                    <input
                      aria-label={`${label} course`}
                      className="field h-9 font-mono uppercase"
                      maxLength={32}
                      value={row.course_code ?? ""}
                      onChange={(e) => patch(row.key, { course_code: blank(e.target.value) })}
                    />
                  </td>
                  <td>
                    <input
                      aria-label={`${label} section`}
                      className="field h-9 w-20"
                      maxLength={32}
                      value={row.section ?? ""}
                      onChange={(e) => patch(row.key, { section: blank(e.target.value) })}
                    />
                  </td>
                  <td>
                    <input
                      aria-label={`${label} room`}
                      list="room-options"
                      className="field h-9 font-mono"
                      maxLength={64}
                      value={row.room_text ?? ""}
                      onChange={(e) =>
                        patch(row.key, { room_text: blank(e.target.value), room_id: null, room_candidates: [] })
                      }
                    />
                    {row.room_id === null && row.room_candidates.length > 0 && (
                      <RoomChoices
                        rowLabel={label}
                        candidates={row.room_candidates}
                        roomLabels={roomLabels}
                        onPick={(id) => patch(row.key, { room_id: id, issue: null })}
                      />
                    )}
                    {row.room_id !== null && (
                      <span className="mt-0.5 block text-[11px] text-free">→ {roomLabels.get(row.room_id) ?? "matched"}</span>
                    )}
                  </td>
                  <td>
                    <input
                      aria-label={`${label} teacher`}
                      className="field h-9"
                      maxLength={120}
                      value={row.teacher ?? ""}
                      onChange={(e) => patch(row.key, { teacher: blank(e.target.value) })}
                    />
                  </td>
                  <td className="align-top">
                    <button
                      type="button"
                      className="btn btn-ghost h-9 px-2 text-sm"
                      aria-label={`Remove ${label.toLowerCase()}`}
                      onClick={() => remove(row.key)}
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <ul className="space-y-1 text-sm" aria-live="polite">
        {rows.map((row, index) =>
          row.issue ? (
            <li key={row.key} className={isBlocking(row.issue) ? "text-occupied" : "text-ink-2"}>
              Row {index + 1}: {ISSUE_TEXT[row.issue]}
              {row.raw_text && <span className="ml-2 font-mono text-xs text-ink-3">“{row.raw_text.slice(0, 80)}”</span>}
            </li>
          ) : null,
        )}
      </ul>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-line" onClick={add}>
          Add row
        </button>
        <span className="flex-1" />
        {isDirty && <span className="text-sm text-ink-2">Unsaved changes</span>}
        <button type="button" className="btn btn-line" disabled={isSaving} onClick={() => onSave(rows, false)}>
          Save and check
        </button>
        <button
          type="button"
          className="btn btn-ink"
          disabled={isSaving || rows.length === 0 || (!isDirty && issueCount > 0)}
          onClick={() => onSave(rows, true)}
        >
          {isSaving ? "Saving…" : "Submit for review"}
        </button>
      </div>
    </div>
  );
}
