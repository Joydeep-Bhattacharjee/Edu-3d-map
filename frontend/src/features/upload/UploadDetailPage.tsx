import { useMemo, useState } from "react";
import { Link, useParams } from "react-router";

import { ApiError, errorMessage } from "../../api/client";
import { useCampuses, usePatchRows, useUpload } from "../../api/hooks";
import type { Upload } from "../../api/types";
import { roomLabelMap } from "../../lib/rooms";
import { WEEKDAYS } from "../../lib/time";
import type { RowDraft } from "./RowsEditor";
import { ISSUE_TEXT, RowsEditor, draftsFrom, toPatchRow } from "./RowsEditor";
import { UPLOAD_STATUS_TEXT, UPLOAD_STATUS_TONE, formatStamp, sectionLabel } from "./uploadLabels";

function StatusNote({ upload }: { upload: Upload }) {
  switch (upload.status) {
    case "parsing":
      return <p className="text-ink-2">Reading your PDF. This usually takes a few seconds.</p>;
    case "failed":
      return (
        <div className="space-y-2">
          <p className="text-occupied">{upload.error ?? "We could not read this PDF."}</p>
          <Link to="/upload" className="btn btn-line">
            Try again or enter rows manually
          </Link>
        </div>
      );
    case "submitted":
      return <p className="text-ink-2">Thanks. A moderator will review it, usually within a day.</p>;
    case "auto_published":
      return <p className="text-free">This is the routine already published for your section, so it was confirmed straight away.</p>;
    case "approved":
      return <p className="text-free">Approved and published to the map.</p>;
    case "rejected":
      return <p className="text-occupied">Rejected{upload.review_note ? `: ${upload.review_note}` : "."}</p>;
    case "parsed":
      return <p className="text-ink-2">Check every row against your routine, fix anything highlighted, then submit.</p>;
  }
}

function ReadOnlyRows({ upload, roomLabels }: { upload: Upload; roomLabels: ReadonlyMap<number, string> }) {
  if (upload.rows.length === 0) return null;
  return (
    <div className="overflow-x-auto rounded-[4px] border border-rule">
      <table className="data-table w-full">
        <thead>
          <tr>
            <th scope="col">Day</th>
            <th scope="col">Time</th>
            <th scope="col">Course</th>
            <th scope="col">Room</th>
            <th scope="col">Note</th>
          </tr>
        </thead>
        <tbody>
          {upload.rows.map((r) => (
            <tr key={r.id}>
              <td>{r.fields.weekday === null ? "—" : WEEKDAYS[r.fields.weekday]}</td>
              <td className="font-mono text-xs">
                {r.fields.start ?? "?"}–{r.fields.end ?? "?"}
              </td>
              <td className="font-mono">{r.fields.course_code ?? "—"}</td>
              <td className="font-mono">{r.fields.room_id ? roomLabels.get(r.fields.room_id) : (r.fields.room_text ?? "—")}</td>
              <td className="text-xs text-ink-2">{r.issue ? ISSUE_TEXT[r.issue] : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The API keeps the corrections of a refused submit, so that answer replaces the form as well. */
function wasSaved(error: unknown): boolean {
  return error === null || (error instanceof ApiError && error.code === "rows_invalid");
}

export default function UploadDetailPage() {
  const { id } = useParams();
  const uploadId = Number(id);
  const upload = useUpload(uploadId);
  const campuses = useCampuses();
  const patchRows = usePatchRows(uploadId);
  const [savedVersion, setSavedVersion] = useState(0);
  const roomLabels = useMemo(() => roomLabelMap(campuses.data), [campuses.data]);
  const roomOptions = useMemo(() => [...new Set(roomLabels.values())].sort(), [roomLabels]);

  if (!Number.isInteger(uploadId) || uploadId <= 0) {
    return <p className="p-6">That upload link is not valid.</p>;
  }
  if (upload.isPending) return <p className="p-6 text-sm text-ink-3">Loading upload…</p>;
  if (upload.isError) return <p className="p-6 text-occupied">{errorMessage(upload.error)}</p>;

  const data = upload.data;
  // The form starts again from the saved rows after a save, and only then: a background
  // refresh or a failed request must never throw away what the student typed.
  const save = (rows: RowDraft[], submit: boolean) =>
    patchRows.mutate(
      { rows: rows.map(toPatchRow), submit },
      { onSettled: (_upload, error) => wasSaved(error) && setSavedVersion((v) => v + 1) },
    );

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-6xl space-y-5 p-4 sm:p-6">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <Link to="/upload" className="text-sm text-ink-2 underline">
              ← Your uploads
            </Link>
            <h1 className="text-2xl font-semibold">{sectionLabel(data.section)}</h1>
            <p className="text-sm text-ink-3">Uploaded {formatStamp(data.created_at)}</p>
          </div>
          <p className={`text-lg font-semibold ${UPLOAD_STATUS_TONE[data.status]}`} aria-live="polite">
            {UPLOAD_STATUS_TEXT[data.status]}
          </p>
        </header>

        <StatusNote upload={data} />

        {patchRows.isError && (
          <p className="rounded-[4px] border border-occupied px-3 py-2 text-sm text-occupied" role="alert">
            {errorMessage(patchRows.error)}
          </p>
        )}

        {data.status === "parsed" ? (
          <RowsEditor
            key={savedVersion}
            initial={draftsFrom(data.rows)}
            roomLabels={roomLabels}
            roomOptions={roomOptions}
            isSaving={patchRows.isPending}
            onSave={save}
          />
        ) : (
          <ReadOnlyRows upload={data} roomLabels={roomLabels} />
        )}
      </div>
    </div>
  );
}
