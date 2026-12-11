/** Moderator work (PRD F4): the upload queue, schedule conflicts and student reports. */
import { useMemo, useState } from "react";

import { errorMessage } from "../../api/client";
import { useCampuses, useConflicts, useReports, useResolveConflict, useReview, useUpdateReport, useUpload, useUploadQueue } from "../../api/hooks";
import type { ClassSession, Report, UploadSummary } from "../../api/types";
import { roomLabelMap } from "../../lib/rooms";
import { WEEKDAYS } from "../../lib/time";
import { ISSUE_TEXT } from "../upload/RowsEditor";
import { formatStamp, sectionLabel } from "../upload/uploadLabels";
import { RoutineChangeNote, removesTooMuch } from "./RoutineChangeNote";

function useRoomLabels() {
  const campuses = useCampuses();
  return useMemo(() => roomLabelMap(campuses.data), [campuses.data]);
}

function Empty({ children }: { children: string }) {
  return <p className="rounded-[4px] border border-dashed border-rule px-4 py-8 text-center text-sm text-ink-2">{children}</p>;
}

function UploadReview({ summary, onDone }: { summary: UploadSummary; onDone: () => void }) {
  const upload = useUpload(summary.id);
  const review = useReview();
  const labels = useRoomLabels();
  const [note, setNote] = useState("");
  const [checked, setChecked] = useState<string | null>(null);

  if (upload.isPending) return <p className="text-sm text-ink-3">Loading rows…</p>;
  if (upload.isError) return <p className="text-sm text-occupied">{errorMessage(upload.error)}</p>;

  const { change } = upload.data;
  const needsCheck = removesTooMuch(change);
  const removed = change?.removed ?? [];
  const removedIds = removed.map((s) => s.id).join(); // a tick counts for this list, not for a later one
  const isChecked = checked === removedIds;
  const decide = (action: "approve" | "reject") =>
    review.mutate({ id: summary.id, action, note: note.trim() || undefined, removes: removed.length }, { onSuccess: onDone });

  return (
    <div className="space-y-3">
      {upload.data.uploader_email && <p className="text-xs text-ink-3">From {upload.data.uploader_email}</p>}
      {upload.data.copied_from.length > 0 && (
        <p className="rounded-[4px] border border-probably bg-probably/10 px-3 py-2 text-sm" role="note">
          <strong>Is this really {sectionLabel(summary.section)}?</strong> Every class here is already published for{" "}
          {upload.data.copied_from.map(sectionLabel).join(", ")}, and none for this section. Approving counts the section as done, which can
          turn "Probably free" into "Free".
        </p>
      )}
      {change && <RoutineChangeNote change={change} roomLabels={labels} />}
      <div className="overflow-x-auto">
        <table className="data-table w-full">
          <thead>
            <tr>
              <th scope="col">Day</th>
              <th scope="col">Time</th>
              <th scope="col">Course</th>
              <th scope="col">Room</th>
              <th scope="col">In the PDF</th>
              <th scope="col">Check</th>
            </tr>
          </thead>
          <tbody>
            {upload.data.rows.map((r) => (
              <tr key={r.id} className={r.issue ? "bg-probably/10" : undefined}>
                <td>{r.fields.weekday === null ? "—" : WEEKDAYS[r.fields.weekday]}</td>
                <td className="font-mono text-xs">
                  {r.fields.start}–{r.fields.end}
                </td>
                <td className="font-mono">{r.fields.course_code}</td>
                <td className="font-mono">{r.fields.room_id ? labels.get(r.fields.room_id) : r.fields.room_text}</td>
                <td className="font-mono text-xs text-ink-2">{r.raw_text || "Typed by hand"}</td>
                <td className="text-xs">{r.issue ? ISSUE_TEXT[r.issue] : "OK"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <label className="block space-y-1 text-sm">
        <span className="font-semibold">Note to the student (optional)</span>
        <input className="field" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      {review.isError && (
        <p className="text-sm text-occupied" role="alert">
          {errorMessage(review.error)}
        </p>
      )}
      {needsCheck && (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={isChecked} onChange={(e) => setChecked(e.target.checked ? removedIds : null)} />
          <span>I checked that these classes really ended.</span>
        </label>
      )}
      <div className="flex gap-2">
        <button
          type="button"
          className="btn btn-ink"
          disabled={review.isPending || (needsCheck && !isChecked)}
          onClick={() => decide("approve")}
        >
          Approve and publish
        </button>
        <button type="button" className="btn btn-line" disabled={review.isPending} onClick={() => decide("reject")}>
          Reject
        </button>
      </div>
      <p className="text-xs text-ink-3">
        Rows that clash with a published class go to Conflicts instead of replacing it.
      </p>
    </div>
  );
}

export function QueueTab() {
  const queue = useUploadQueue();
  const [openId, setOpenId] = useState<number | null>(null);

  if (queue.isPending) return <p className="text-sm text-ink-3">Loading queue…</p>;
  if (queue.isError) return <p className="text-sm text-occupied">{errorMessage(queue.error)}</p>;
  if (queue.data.length === 0) return <Empty>No uploads are waiting for review.</Empty>;

  return (
    <ul className="space-y-2">
      {queue.data.map((u) => {
        const isOpen = openId === u.id;
        return (
          <li key={u.id} className="plate p-3">
            <button
              type="button"
              aria-expanded={isOpen}
              className="flex w-full items-center justify-between gap-3 text-left"
              onClick={() => setOpenId(isOpen ? null : u.id)}
            >
              <span>
                <span className="block font-semibold">{sectionLabel(u.section)}</span>
                <span className="block text-xs text-ink-3">
                  {formatStamp(u.created_at)} · {u.row_count} rows
                  {u.issue_count > 0 && ` · ${u.issue_count} flagged`}
                </span>
              </span>
              <span className="text-sm text-ink-2">{isOpen ? "Close" : "Review"}</span>
            </button>
            {isOpen && (
              <div className="mt-3 border-t border-rule pt-3">
                <UploadReview summary={u} onDone={() => setOpenId(null)} />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function PublishedClass({ session }: { session: ClassSession }) {
  return (
    <li>
      <span className="font-mono font-semibold">{session.course_code}</span> {WEEKDAYS[session.weekday]}{" "}
      <span className="font-mono text-xs">
        {session.start_time}–{session.end_time}
      </span>
      <span className="block text-xs text-ink-3">
        {session.source === "master" ? "Official routine" : "Student upload"} · {session.confirmations} confirmation
        {session.confirmations === 1 ? "" : "s"}
      </span>
    </li>
  );
}

export function ConflictsTab() {
  const conflicts = useConflicts();
  const resolve = useResolveConflict();
  const labels = useRoomLabels();

  if (conflicts.isPending) return <p className="text-sm text-ink-3">Loading conflicts…</p>;
  if (conflicts.isError) return <p className="text-sm text-occupied">{errorMessage(conflicts.error)}</p>;
  if (conflicts.data.length === 0) return <Empty>No conflicts. Every published slot agrees.</Empty>;

  return (
    <ul className="space-y-3">
      {resolve.isError && (
        <li className="text-sm text-occupied" role="alert">
          {errorMessage(resolve.error)}
        </li>
      )}
      {conflicts.data.map(({ row, section, existing }) => {
        const room = row.fields.room_id ? labels.get(row.fields.room_id) : row.fields.room_text;
        const day = row.fields.weekday === null ? "?" : WEEKDAYS[row.fields.weekday];
        const isOfficial = existing.some((s) => s.source === "master");
        return (
          <li key={row.id} className="plate grid gap-3 p-3 sm:grid-cols-2">
            <div>
              <p className="eyebrow">Published</p>
              <ul className="space-y-1">
                {existing.map((s) => (
                  <PublishedClass key={s.id} session={s} />
                ))}
              </ul>
            </div>
            <div>
              <p className="eyebrow">New upload · {sectionLabel(section)}</p>
              <p>
                <span className="font-mono font-semibold">{row.fields.course_code}</span> {day}{" "}
                <span className="font-mono text-xs">
                  {row.fields.start}–{row.fields.end}
                </span>
                <span className="block text-xs text-ink-3">Room {room}</span>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
              <button
                type="button"
                className="btn btn-line"
                disabled={resolve.isPending}
                onClick={() => resolve.mutate({ rowId: row.id, action: "keep_existing" })}
              >
                Keep published
              </button>
              <button
                type="button"
                className="btn btn-ink"
                disabled={resolve.isPending || isOfficial}
                onClick={() => resolve.mutate({ rowId: row.id, action: "use_new" })}
              >
                {existing.length > 1 ? `Use new upload, remove ${existing.length} classes` : "Use new upload"}
              </button>
              {isOfficial && <p className="text-xs text-ink-2">The official routine wins. Import a corrected one if it is wrong.</p>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

const REPORT_FILTERS: Report["status"][] = ["open", "resolved", "dismissed"];

export function ReportsTab() {
  const [status, setStatus] = useState<Report["status"]>("open");
  const reports = useReports(status);
  const update = useUpdateReport();
  const labels = useRoomLabels();

  return (
    <div className="space-y-3">
      <div className="flex gap-1" role="group" aria-label="Report status">
        {REPORT_FILTERS.map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={status === s}
            className={`btn h-9 px-3 text-sm capitalize ${status === s ? "btn-ink" : "btn-line"}`}
            onClick={() => setStatus(s)}
          >
            {s}
          </button>
        ))}
      </div>
      {reports.isPending && <p className="text-sm text-ink-3">Loading reports…</p>}
      {reports.isError && <p className="text-sm text-occupied">{errorMessage(reports.error)}</p>}
      {reports.data?.length === 0 && <Empty>{`No ${status} reports.`}</Empty>}
      <ul className="space-y-2">
        {reports.data?.map((r) => (
          <li key={r.id} className="plate flex flex-wrap items-start justify-between gap-3 p-3">
            <div>
              <p className="font-mono font-semibold">{labels.get(r.room_id) ?? `Room ${r.room_id}`}</p>
              <p className="text-sm">{r.note}</p>
              <p className="text-xs text-ink-3">{formatStamp(r.created_at)}</p>
            </div>
            {r.status === "open" && (
              <div className="flex gap-2">
                <button
                  type="button"
                  className="btn btn-ink h-9 text-sm"
                  disabled={update.isPending}
                  onClick={() => update.mutate({ id: r.id, status: "resolved" })}
                >
                  Resolved
                </button>
                <button
                  type="button"
                  className="btn btn-line h-9 text-sm"
                  disabled={update.isPending}
                  onClick={() => update.mutate({ id: r.id, status: "dismissed" })}
                >
                  Dismiss
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
