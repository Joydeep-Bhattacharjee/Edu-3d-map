/** My routine (PRD P1): the student's section, remembered on the device, for the next seven days. */
import { useMemo } from "react";
import { Link, useNavigate } from "react-router";

import { errorMessage } from "../../api/client";
import { useCampuses, useRoutine, useSections } from "../../api/hooks";
import type { ListedSection } from "../../api/types";
import { flattenCampus, roomLabelMap } from "../../lib/rooms";
import { useCampusNow } from "../../lib/useCampusClock";
import { useMapStore } from "../../store/mapStore";
import { RoutineDay } from "./RoutineDay";
import { isSameSection, useSavedSection } from "./savedSection";

const nameOf = (s: ListedSection) => [s.department, s.batch, s.label].filter(Boolean).join(" ");

function SectionPicker({ sections, value, onChange }: { sections: readonly ListedSection[]; value: ListedSection | undefined; onChange: (s: ListedSection | null) => void }) {
  const departments = [...new Set(sections.map((s) => s.department))];
  return (
    <label className="block max-w-sm space-y-1 text-sm">
      <span className="block font-semibold">Your section</span>
      <select
        className="field"
        value={value?.id ?? ""}
        onChange={(e) => onChange(sections.find((s) => s.id === Number(e.target.value)) ?? null)}
      >
        <option value="">Choose your section</option>
        {departments.map((d) => (
          <optgroup key={d} label={d}>
            {sections
              .filter((s) => s.department === d)
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {nameOf(s)}
                  {s.classes === 0 ? " (no routine yet)" : ""}
                </option>
              ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
}

function MissingRoutine({ section }: { section: ListedSection }) {
  const params = new URLSearchParams({ department: section.department, batch: section.batch, section: section.label });
  return (
    <div className="space-y-3 rounded-[6px] border border-dashed border-ink-3 p-6">
      <p className="text-lg font-semibold">Nobody has shared the routine of {nameOf(section)} yet.</p>
      <p className="text-sm text-ink-2">Upload the PDF once, and your whole section has it here. It also makes the free rooms on the map more certain.</p>
      <Link to={`/upload?${params}`} className="btn btn-ink">
        Upload this routine
      </Link>
    </div>
  );
}

function Week({ section }: { section: ListedSection }) {
  const now = useCampusNow();
  const navigate = useNavigate();
  const campuses = useCampuses();
  const routine = useRoutine(section.id);
  const roomLabels = useMemo(() => roomLabelMap(campuses.data), [campuses.data]);

  const showRoom = (roomId: number) => {
    for (const campus of campuses.data ?? []) {
      const entry = flattenCampus(campus).find((e) => e.room.id === roomId);
      if (!entry) continue;
      useMapStore.getState().setCampus(campus.slug);
      useMapStore.getState().focusRoom({ buildingId: entry.building.id, floorId: entry.floor.id, roomId });
      navigate("/");
      return;
    }
  };

  if (routine.isPending) return <p className="text-sm text-ink-3">Loading your week…</p>;
  if (!routine.data) return <p className="text-sm text-occupied">{errorMessage(routine.error)}</p>;
  const days = routine.data.days.filter((d) => d.on_date >= now.date);
  return (
    <div>
      {routine.isError && (
        <p role="alert" className="pb-3 text-sm text-occupied">
          Cannot reach the server. {days.length > 0 ? "New cancellations may be missing." : "The routine saved on this device is from an earlier week."}
        </p>
      )}
      {days.map((day) => (
        <RoutineDay key={day.on_date} day={day} isToday={day.on_date === now.date} now={now.time} roomLabels={roomLabels} onRoom={showRoom} />
      ))}
      <p className="border-t border-rule pt-4 text-xs text-ink-2">
        From routines shared by students and checked by a moderator, or the official one. Something wrong? Upload the current PDF.
      </p>
    </div>
  );
}

export default function RoutinePage() {
  const campus = useMapStore((s) => s.campus);
  const list = useSections(campus);
  const [saved, save] = useSavedSection();
  const section = saved ? list.data?.sections.find((s) => isSameSection(s, saved)) : undefined;

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-3xl space-y-5 p-4 sm:p-6">
        <header>
          <h1 className="text-2xl font-semibold">My routine</h1>
          <p className="text-sm text-ink-2">{list.data?.semester?.name ?? "Your classes for the next seven days"}</p>
        </header>
        {list.isPending && <p className="text-sm text-ink-3">Loading sections…</p>}
        {list.isError && !list.data && <p className="text-sm text-occupied">{errorMessage(list.error)}</p>}
        {list.data && !list.data.semester && <p className="text-ink-2">No semester is running today, so there are no classes to show.</p>}
        {list.data?.semester && (
          <>
            {list.data.sections.length === 0 ? (
              <p className="text-ink-2">
                No section has a routine this semester. <Link to="/upload" className="underline">Share yours</Link> to start.
              </p>
            ) : (
              <SectionPicker sections={list.data.sections} value={section} onChange={save} />
            )}
            {saved && !section && list.data.sections.length > 0 && (
              <p className="text-sm text-ink-2">
                {saved.department} {saved.batch} {saved.label} is not in this semester's list. Choose your section again.
              </p>
            )}
            {section && (section.classes === 0 ? <MissingRoutine section={section} /> : <Week key={section.id} section={section} />)}
          </>
        )}
      </div>
    </div>
  );
}
