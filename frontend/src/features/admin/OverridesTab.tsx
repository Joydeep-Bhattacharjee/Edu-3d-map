/** Date-specific changes (PRD F4): cancel a class, add a makeup class or booking, close a room. */
import { useMemo, useState } from "react";
import type { FormEvent } from "react";

import { errorMessage } from "../../api/client";
import type { OverrideInput } from "../../api/hooks";
import { useCampuses, useCreateOverride, useDeleteOverride, useOverrides, useSchedule } from "../../api/hooks";
import type { OverrideKind } from "../../api/types";
import { roomLabelMap } from "../../lib/rooms";
import { formatDateLabel } from "../../lib/time";
import { useCampusNow } from "../../lib/useCampusClock";
import { RoomPicker } from "./RoomPicker";

const KIND_TEXT: Record<OverrideKind, string> = {
  cancellation: "Cancel a class",
  makeup: "Makeup class",
  booking: "Booking",
  closure: "Close the room",
};

const blank = (v: string) => (v.trim() === "" ? null : v.trim());

type ClassesThatDayProps = { roomId: number; date: string; isBusy: boolean; onCancel: (sessionId: number) => void };

function ClassesThatDay({ roomId, date, isBusy, onCancel }: ClassesThatDayProps) {
  const schedule = useSchedule(roomId, date, null);
  const classes = (schedule.data?.blocks ?? []).filter((b) => b.kind === "class" && b.session_id !== null && !b.cancelled);
  if (schedule.isPending) return <p className="text-sm text-ink-3">Loading classes…</p>;
  if (classes.length === 0) return <p className="text-sm text-ink-2">No classes in this room on that day.</p>;
  return (
    <ul className="divide-y divide-rule rounded-[4px] border border-rule">
      {classes.map((b) => (
        <li key={b.session_id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
          <span>
            <span className="font-mono font-semibold">{b.course_code}</span>{" "}
            <span className="font-mono text-xs">
              {b.start}–{b.end}
            </span>
          </span>
          <button
            type="button"
            className="btn btn-line h-8 px-2 text-xs"
            disabled={isBusy}
            onClick={() => onCancel(b.session_id as number)}
          >
            Cancel this class
          </button>
        </li>
      ))}
    </ul>
  );
}

export function OverridesTab() {
  const today = useCampusNow().date;
  const overrides = useOverrides(today);
  const create = useCreateOverride();
  const remove = useDeleteOverride();
  const campuses = useCampuses();
  const labels = useMemo(() => roomLabelMap(campuses.data), [campuses.data]);
  const [roomId, setRoomId] = useState<number | null>(null);
  const [date, setDate] = useState(today);
  const [kind, setKind] = useState<OverrideKind>("makeup");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [course, setCourse] = useState("");
  const [note, setNote] = useState("");

  const base = (k: OverrideKind): OverrideInput => ({
    room_id: roomId as number,
    on_date: date,
    kind: k,
    start_time: blank(start),
    end_time: blank(end),
    session_id: null,
    course_code: blank(course),
    note: blank(note),
  });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (roomId === null) return;
    create.mutate(base(kind), { onSuccess: () => setNote("") });
  };
  const cancelClass = (sessionId: number) => {
    if (roomId === null) return;
    create.mutate({ ...base("cancellation"), start_time: null, end_time: null, course_code: null, session_id: sessionId });
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[22rem_1fr]">
      <form onSubmit={handleSubmit} className="plate space-y-3 p-4">
        <h2 className="font-semibold">Add a change</h2>
        <RoomPicker label="Room" onChange={setRoomId} />
        <label className="block space-y-1 text-sm">
          <span className="font-semibold">Date</span>
          <input type="date" className="field" required value={date} min={today} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label className="block space-y-1 text-sm">
          <span className="font-semibold">Change</span>
          <select className="field" value={kind} onChange={(e) => setKind(e.target.value as OverrideKind)}>
            {(Object.keys(KIND_TEXT) as OverrideKind[]).map((k) => (
              <option key={k} value={k}>
                {KIND_TEXT[k]}
              </option>
            ))}
          </select>
        </label>

        {kind === "cancellation" ? (
          roomId !== null ? (
            <ClassesThatDay roomId={roomId} date={date} isBusy={create.isPending} onCancel={cancelClass} />
          ) : (
            <p className="text-sm text-ink-2">Pick a room to see its classes.</p>
          )
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1 text-sm">
                <span className="font-semibold">From</span>
                <input type="time" className="field" required={kind !== "closure"} value={start} onChange={(e) => setStart(e.target.value)} />
              </label>
              <label className="space-y-1 text-sm">
                <span className="font-semibold">To</span>
                <input type="time" className="field" required={kind !== "closure"} value={end} onChange={(e) => setEnd(e.target.value)} />
              </label>
            </div>
            {kind === "closure" && <p className="text-xs text-ink-3">Leave both times empty to close it all day.</p>}
            {kind === "makeup" && (
              <label className="block space-y-1 text-sm">
                <span className="font-semibold">Course</span>
                <input className="field font-mono uppercase" maxLength={32} value={course} onChange={(e) => setCourse(e.target.value)} />
              </label>
            )}
            <label className="block space-y-1 text-sm">
              <span className="font-semibold">Note</span>
              <input className="field" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
            <button type="submit" className="btn btn-ink w-full" disabled={roomId === null || create.isPending}>
              Save change
            </button>
          </>
        )}
        {create.isError && (
          <p className="text-sm text-occupied" role="alert">
            {errorMessage(create.error)}
          </p>
        )}
        {create.isSuccess && <p className="text-sm text-free" role="status">Saved. The map updates straight away.</p>}
      </form>

      <section aria-labelledby="upcoming-changes" className="space-y-2">
        <h2 id="upcoming-changes" className="font-semibold">
          Upcoming changes
        </h2>
        {overrides.isPending && <p className="text-sm text-ink-3">Loading…</p>}
        {overrides.isError && <p className="text-sm text-occupied">{errorMessage(overrides.error)}</p>}
        {overrides.data?.length === 0 && <p className="text-sm text-ink-2">No changes from today on.</p>}
        <ul className="divide-y divide-rule">
          {overrides.data?.map((o) => (
            <li key={o.id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span>
                <span className="font-mono font-semibold">{labels.get(o.room_id) ?? `Room ${o.room_id}`}</span>{" "}
                {formatDateLabel(o.on_date)} · {KIND_TEXT[o.kind]}
                {o.start_time && (
                  <span className="font-mono text-xs">
                    {" "}
                    {o.start_time}–{o.end_time}
                  </span>
                )}
                {o.course_code && <span className="font-mono"> {o.course_code}</span>}
                {o.note && <span className="block text-xs text-ink-3">{o.note}</span>}
              </span>
              <button
                type="button"
                className="btn btn-ghost h-8 px-2 text-xs"
                disabled={remove.isPending}
                onClick={() => remove.mutate(o.id)}
              >
                Undo
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
