/** Routine data for a semester (PRD F5, 7): master import, expected sections, coverage. */
import { useState } from "react";
import type { FormEvent } from "react";

import { ApiError, errorMessage } from "../../api/client";
import { useCoverage, useCsvImport, useSemesters } from "../../api/hooks";
import type { CoverageReport as Report } from "../../api/types";
import { STATUS_META } from "../../lib/status";

const MASTER_COLUMNS = "campus, day, start, end, course_code, department, batch, section, room, teacher";
const SECTION_COLUMNS = "department, batch, label";
const MAX_LINE_ERRORS = 20;

function CsvImport({ kind, semesterId }: { kind: "master" | "sections"; semesterId: number }) {
  const importCsv = useCsvImport(kind);
  const [file, setFile] = useState<File | null>(null);
  const isMaster = kind === "master";
  const lineErrors = importCsv.error instanceof ApiError ? importCsv.error.details : [];

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (file) importCsv.mutate({ semesterId, file });
  };

  return (
    <form onSubmit={handleSubmit} className="plate space-y-2 p-4">
      <h3 className="font-semibold">{isMaster ? "Master routine (official)" : "Expected sections"}</h3>
      <p className="text-sm text-ink-2">
        {isMaster
          ? "Replaces the official classes of every department in the file. All rows must be valid or nothing is imported."
          : "The list of sections that should have a routine. Coverage is measured against it."}
      </p>
      <p className="font-mono text-xs text-ink-3">Columns: {isMaster ? MASTER_COLUMNS : SECTION_COLUMNS}</p>
      <input type="file" accept=".csv,text/csv" required onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="block text-sm" />
      <button type="submit" className="btn btn-ink" disabled={!file || importCsv.isPending}>
        {importCsv.isPending ? "Importing…" : "Import CSV"}
      </button>
      {importCsv.isError && (
        <div className="text-sm text-occupied" role="alert">
          <p>{errorMessage(importCsv.error)}</p>
          {lineErrors.length > 0 && (
            <ul className="mt-1 list-disc pl-5 font-mono text-xs">
              {lineErrors.slice(0, MAX_LINE_ERRORS).map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      {importCsv.isSuccess && (
        <p className="text-sm text-free" role="status">
          Imported: {Object.entries(importCsv.data.counts).map(([k, v]) => `${k} ${v}`).join(", ")}
        </p>
      )}
    </form>
  );
}

/** What an empty slot in the building is called on the map (PRD 4), and what would improve it. */
function emptySlot(b: Report["buildings"][number]): { state: "free" | "probably_free" | "unknown"; why: string | null } {
  if (!b.has_classes) return { state: "unknown", why: "No class published here yet" };
  if (b.confident) return { state: "free", why: null };
  if (b.missing_departments.length > 0) return { state: "probably_free", why: `No section list for ${b.missing_departments.join(", ")}` };
  return { state: "probably_free", why: b.expected === 0 ? "No section list" : `${b.expected - b.published} routines missing or too short` };
}

const STATE_TONE = { free: "text-free", probably_free: "text-probably-ink", unknown: "text-ink-2" } as const;

function SectionNames({ title, sections, showCount = false }: { title: string; sections: Report["sections"]; showCount?: boolean }) {
  if (sections.length === 0) return null;
  return (
    <details className="text-sm">
      <summary className="cursor-pointer font-semibold">{title}</summary>
      <ul className="mt-2 columns-2 font-mono text-xs sm:columns-4">
        {sections.map((s) => (
          <li key={s.id}>
            {s.department} {s.batch} {s.label}
            {showCount && ` (${s.classes})`}
          </li>
        ))}
      </ul>
    </details>
  );
}

function CoverageReport({ semesterId }: { semesterId: number }) {
  const coverage = useCoverage(semesterId);
  if (coverage.isPending) return <p className="text-sm text-ink-3">Loading coverage…</p>;
  if (coverage.isError) return <p className="text-sm text-occupied">{errorMessage(coverage.error)}</p>;
  const report = coverage.data;
  const missing = report.sections.filter((s) => s.classes === 0);
  const thin = report.sections.filter((s) => s.thin);

  return (
    <section className="space-y-3" aria-labelledby="coverage-title">
      <h3 id="coverage-title" className="font-semibold">
        Coverage
      </h3>
      <p className="max-w-2xl text-sm text-ink-2">
        A building's empty rooms show as Free when {Math.round(report.threshold * 100)}% of the sections that can use it have a
        routine, uploaded or official. Until then they show as Probably free.
      </p>
      <div className="overflow-x-auto">
        <table className="data-table w-full">
          <thead>
            <tr>
              <th scope="col">Building</th>
              <th scope="col">Departments</th>
              <th scope="col">Sections in</th>
              <th scope="col">Coverage</th>
              <th scope="col">Empty rooms show as</th>
            </tr>
          </thead>
          <tbody>
            {report.buildings.map((b) => {
              const { state, why } = emptySlot(b);
              return (
                <tr key={b.building_id}>
                  <th scope="row" className="font-mono">
                    {b.campus}/{b.building}
                  </th>
                  <td>{b.departments.join(", ") || "all"}</td>
                  <td className="font-mono">
                    {b.published}/{b.expected}
                  </td>
                  <td className="font-mono">{b.ratio === null ? "—" : `${Math.round(b.ratio * 100)}%`}</td>
                  <td>
                    <span className={`font-semibold ${STATE_TONE[state]}`}>{STATUS_META[state].label}</span>
                    {why && <span className="block text-xs text-ink-2">{why}</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <SectionNames title={`${missing.length} sections without a published routine`} sections={missing} />
      <SectionNames
        title={`${thin.length} routines too short to count (under ${report.min_section_classes} classes, or half of the department's usual)`}
        sections={thin}
        showCount
      />
    </section>
  );
}

export function DataTab() {
  const semesters = useSemesters();
  const [chosen, setChosen] = useState<number | null>(null);
  const fallback = semesters.data?.find((s) => s.status === "active") ?? semesters.data?.[0];
  const semesterId = chosen ?? fallback?.id ?? null;

  if (semesters.isPending) return <p className="text-sm text-ink-3">Loading semesters…</p>;
  if (semesterId === null) return <p className="text-sm text-ink-2">Create a semester first.</p>;

  return (
    <div className="space-y-5">
      <label className="flex items-center gap-2 text-sm">
        <span className="font-semibold">Semester</span>
        <select className="field h-9 w-auto" value={semesterId} onChange={(e) => setChosen(Number(e.target.value))}>
          {semesters.data?.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} ({s.status})
            </option>
          ))}
        </select>
      </label>
      <div className="grid gap-4 md:grid-cols-2">
        <CsvImport key={`master-${semesterId}`} kind="master" semesterId={semesterId} />
        <CsvImport key={`sections-${semesterId}`} kind="sections" semesterId={semesterId} />
      </div>
      <CoverageReport semesterId={semesterId} />
    </div>
  );
}
