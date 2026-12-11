/** Semesters and their holidays (PRD F4): prepare, activate, correct, archive. */
import { useState } from "react";
import type { FormEvent } from "react";

import type { SemesterInput } from "../../api/hooks";
import { useAddHoliday, useCampuses, useCreateSemester, usePatchSemester, useRemoveHoliday, useSemesters } from "../../api/hooks";
import type { Campus, Semester } from "../../api/types";
import { ConfirmButton } from "../../components/ConfirmButton";
import { WEEKDAYS, formatDateLabel } from "../../lib/time";
import { ErrorLine } from "./ErrorLine";
import { SemesterForm } from "./SemesterForm";

const NEW_SEMESTER: SemesterInput = {
  name: "",
  starts_on: "",
  ends_on: "",
  weekend_days: [4, 5], // Friday and Saturday
  opens_at: "08:00",
  closes_at: "18:00",
};

/** Calendars in use, each with the campuses that follow it. */
function calendarsOf(campuses: readonly Campus[]): { calendar: string; campuses: string }[] {
  return [...new Set(campuses.map((c) => c.calendar))].map((calendar) => ({
    calendar,
    campuses: campuses
      .filter((c) => c.calendar === calendar)
      .map((c) => c.name)
      .join(", "),
  }));
}

/** The running semesters that activating this one would archive: one per calendar and day. */
export function replacedBy(semester: Semester, all: readonly Semester[]): Semester[] {
  return all.filter(
    (s) =>
      s.id !== semester.id &&
      s.status === "active" &&
      s.calendar === semester.calendar &&
      s.starts_on <= semester.ends_on &&
      s.ends_on >= semester.starts_on,
  );
}

function Holidays({ semester }: { semester: Semester }) {
  const add = useAddHoliday();
  const remove = useRemoveHoliday();
  const [date, setDate] = useState("");
  const [name, setName] = useState("");
  const isOpen = semester.status !== "archived";
  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    add.mutate({ semesterId: semester.id, on_date: date, name: name.trim() }, { onSuccess: () => setName("") });
  };
  return (
    <div className="space-y-3">
      {semester.holidays.length > 0 && (
        <ul className="flex flex-wrap gap-2 text-xs" aria-label={`Holidays in ${semester.name}`}>
          {semester.holidays.map((h) => (
            <li key={h.id} className="flex items-center gap-1 rounded-[4px] bg-paper-2 px-2 py-1">
              {formatDateLabel(h.on_date)} · {h.name}
              {isOpen && (
                <button
                  type="button"
                  className="grid size-6 place-items-center text-ink-3 hover:text-occupied"
                  aria-label={`Remove holiday ${h.name}`}
                  disabled={remove.isPending}
                  onClick={() => remove.mutate({ semesterId: semester.id, holidayId: h.id })}
                >
                  ×
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {isOpen && (
        <form onSubmit={handleSubmit} className="flex flex-wrap items-end gap-2">
          <label className="space-y-1 text-sm">
            <span className="block font-semibold">Holiday</span>
            <input type="date" className="field h-9" required min={semester.starts_on} max={semester.ends_on} value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label className="flex-1 space-y-1 text-sm">
            <span className="block font-semibold">Name of the holiday</span>
            <input className="field h-9" required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <button type="submit" className="btn btn-line h-9" disabled={add.isPending}>
            Add
          </button>
        </form>
      )}
      <ErrorLine error={add.error ?? remove.error} />
    </div>
  );
}

function StatusButton({ semester, all }: { semester: Semester; all: readonly Semester[] }) {
  const patch = usePatchSemester();
  const replaced = replacedBy(semester, all).map((s) => s.name);
  return (
    <>
      {semester.status === "draft" &&
        (replaced.length > 0 ? (
          <ConfirmButton
            label="Make active"
            question={`This archives ${replaced.join(" and ")}, whose dates overlap. An archived semester cannot be activated again.`}
            confirmLabel="Replace and activate"
            className="btn btn-ink h-9"
            isBusy={patch.isPending}
            onConfirm={() => patch.mutate({ id: semester.id, status: "active" })}
          />
        ) : (
          <button type="button" className="btn btn-ink h-9" disabled={patch.isPending} onClick={() => patch.mutate({ id: semester.id, status: "active" })}>
            Make active
          </button>
        ))}
      {semester.status === "active" && (
        <ConfirmButton
          label="Archive"
          question={`Archive ${semester.name}? Every room shows Unknown until another semester is active. This cannot be undone.`}
          confirmLabel="Archive it"
          isBusy={patch.isPending}
          onConfirm={() => patch.mutate({ id: semester.id, status: "archived" })}
        />
      )}
      <ErrorLine error={patch.error} />
    </>
  );
}

function SemesterCard({ semester, all }: { semester: Semester; all: readonly Semester[] }) {
  const patch = usePatchSemester();
  const [isEditing, setEditing] = useState(false);
  const weekend = semester.weekend_days.map((d) => WEEKDAYS[d]).join(", ") || "none";
  const { name, starts_on, ends_on, weekend_days, opens_at, closes_at } = semester;

  return (
    <li className="plate space-y-3 p-4" tabIndex={-1}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold">
            {name} <span className="eyebrow ml-1">{semester.status}</span>
          </h3>
          <p className="text-sm text-ink-2">
            {formatDateLabel(starts_on)} – {formatDateLabel(ends_on)} · open {opens_at}–{closes_at} · weekend {weekend}
          </p>
          <p className="text-sm text-ink-2">
            {semester.has_master_routine ? "Has official classes. " : "No official routine imported. "}
            Coverage per building is under Routine data.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {semester.status !== "archived" && !isEditing && (
            <button type="button" className="btn btn-line h-9" aria-label={`Edit ${name}`} onClick={() => setEditing(true)}>
              Edit
            </button>
          )}
          <StatusButton semester={semester} all={all} />
        </div>
      </div>
      {isEditing && (
        <SemesterForm
          initial={{ name, starts_on, ends_on, weekend_days, opens_at, closes_at }}
          submitLabel="Save changes"
          isBusy={patch.isPending}
          error={patch.error}
          onSubmit={(values) => patch.mutate({ id: semester.id, ...values }, { onSuccess: () => setEditing(false) })}
          onCancel={() => setEditing(false)}
        />
      )}
      <Holidays semester={semester} />
    </li>
  );
}

function NewSemester({ campuses }: { campuses: readonly Campus[] }) {
  const create = useCreateSemester();
  const calendars = calendarsOf(campuses);
  const [chosen, setChosen] = useState<string | null>(null);
  const [created, setCreated] = useState(0);
  const calendar = chosen ?? calendars[0]?.calendar ?? "default";

  return (
    <section className="plate space-y-3 p-4" aria-labelledby="new-semester">
      <h3 id="new-semester" className="font-semibold">
        New semester (starts as draft)
      </h3>
      <SemesterForm
        key={created} // empty again after each success
        initial={NEW_SEMESTER}
        submitLabel="Create semester"
        isBusy={create.isPending}
        error={create.error}
        onSubmit={(values) => create.mutate({ ...values, calendar }, { onSuccess: () => setCreated((n) => n + 1) })}
      >
        {calendars.length > 1 && (
          <label className="space-y-1 text-sm">
            <span className="block font-semibold">For</span>
            <select className="field" value={calendar} onChange={(e) => setChosen(e.target.value)}>
              {calendars.map((c) => (
                <option key={c.calendar} value={c.calendar}>
                  {c.campuses}
                </option>
              ))}
            </select>
          </label>
        )}
      </SemesterForm>
    </section>
  );
}

export function SemestersTab() {
  const semesters = useSemesters();
  const campuses = useCampuses();
  return (
    <div className="space-y-4">
      <ErrorLine error={semesters.error} />
      <ul className="space-y-3">
        {semesters.data?.map((s) => (
          <SemesterCard key={s.id} semester={s} all={semesters.data} />
        ))}
      </ul>
      <NewSemester campuses={campuses.data ?? []} />
    </div>
  );
}
