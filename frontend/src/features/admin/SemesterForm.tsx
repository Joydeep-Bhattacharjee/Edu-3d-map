/** The fields of a semester, for a new one and for changes to an existing one (PRD F4). */
import { useState } from "react";
import type { FormEvent, ReactNode } from "react";

import type { SemesterInput } from "../../api/hooks";
import { WEEKDAYS } from "../../lib/time";
import { ErrorLine } from "./ErrorLine";

type Props = {
  initial: SemesterInput;
  submitLabel: string;
  isBusy: boolean;
  error: unknown;
  /** Extra fields, such as the calendar of a new semester. */
  children?: ReactNode;
  onSubmit: (values: SemesterInput) => void;
  onCancel?: () => void;
};

export function SemesterForm({ initial, submitLabel, isBusy, error, children, onSubmit, onCancel }: Props) {
  const [values, setValues] = useState(initial);
  const set = (change: Partial<SemesterInput>) => setValues((v) => ({ ...v, ...change }));
  const toggleDay = (day: number) =>
    set({
      weekend_days: values.weekend_days.includes(day)
        ? values.weekend_days.filter((d) => d !== day)
        : [...values.weekend_days, day].sort((a, b) => a - b),
    });
  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    onSubmit({ ...values, name: values.name.trim() });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-3">
        <label className="space-y-1 text-sm">
          <span className="block font-semibold">Name</span>
          <input className="field" required maxLength={64} placeholder="Spring 2027" value={values.name} onChange={(e) => set({ name: e.target.value })} />
        </label>
        <label className="space-y-1 text-sm">
          <span className="block font-semibold">Starts</span>
          <input type="date" className="field" required value={values.starts_on} onChange={(e) => set({ starts_on: e.target.value })} />
        </label>
        <label className="space-y-1 text-sm">
          <span className="block font-semibold">Ends</span>
          <input type="date" className="field" required min={values.starts_on} value={values.ends_on} onChange={(e) => set({ ends_on: e.target.value })} />
        </label>
        <label className="space-y-1 text-sm">
          <span className="block font-semibold">Opens</span>
          <input type="time" className="field" required value={values.opens_at} onChange={(e) => set({ opens_at: e.target.value })} />
        </label>
        <label className="space-y-1 text-sm">
          <span className="block font-semibold">Closes</span>
          <input type="time" className="field" required value={values.closes_at} onChange={(e) => set({ closes_at: e.target.value })} />
        </label>
        {children}
      </div>
      <fieldset className="flex flex-wrap gap-2 text-sm">
        <legend className="mb-1 font-semibold">Weekend</legend>
        {WEEKDAYS.map((d, i) => (
          <label key={d} className="flex items-center gap-1">
            <input type="checkbox" checked={values.weekend_days.includes(i)} onChange={() => toggleDay(i)} />
            {d}
          </label>
        ))}
      </fieldset>
      <ErrorLine error={error} />
      <div className="flex gap-2">
        <button type="submit" className="btn btn-ink" disabled={isBusy}>
          {submitLabel}
        </button>
        {onCancel && (
          <button type="button" className="btn btn-line" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}
