/** Routine upload (PRD F3): a student shares their section's routine PDF, or types it in. */
import { useState } from "react";
import type { DragEvent, FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";

import { errorMessage } from "../../api/client";
import type { SectionInput } from "../../api/hooks";
import { useCreateUpload, useManualUpload, useMyUploads, useSemesters } from "../../api/hooks";
import { useSession } from "../../auth/session";
import { UPLOAD_STATUS_TEXT, UPLOAD_STATUS_TONE, formatStamp, sectionLabel } from "./uploadLabels";

const MAX_BYTES = 4 * 1024 * 1024; // the API's limit, under Vercel's 4.5 MB request limit

/** "My routine" links here with the section already known. */
function sectionFromLink(params: URLSearchParams): SectionInput {
  const text = (key: string) => (params.get(key) ?? "").slice(0, 32);
  return { semester_id: null, department: text("department"), batch: text("batch"), section_label: text("section") };
}

function checkFile(file: File): string | null {
  const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
  if (!isPdf) return "Choose a PDF file.";
  if (file.size > MAX_BYTES) return "That PDF is over 4 MB. Export a smaller copy or enter the rows manually.";
  return null;
}

function MyUploads() {
  const uploads = useMyUploads(true);
  if (uploads.isPending) return <p className="text-sm text-ink-3">Loading your uploads…</p>;
  if (uploads.isError) return <p className="text-sm text-occupied">Could not load your uploads.</p>;
  if (uploads.data.length === 0) return <p className="text-sm text-ink-2">You have not uploaded a routine yet.</p>;
  return (
    <ul className="divide-y divide-rule">
      {uploads.data.map((u) => (
        <li key={u.id}>
          <Link to={`/upload/${u.id}`} className="flex items-center justify-between gap-3 py-2.5 hover:bg-paper-2">
            <span>
              <span className="block font-semibold">{sectionLabel(u.section)}</span>
              <span className="block text-xs text-ink-3">
                {formatStamp(u.created_at)} · {u.row_count} rows
                {u.issue_count > 0 && ` · ${u.issue_count} to fix`}
              </span>
            </span>
            <span className={`text-sm font-semibold ${UPLOAD_STATUS_TONE[u.status]}`}>{UPLOAD_STATUS_TEXT[u.status]}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function UploadPage() {
  const token = useSession((s) => s.token);
  const navigate = useNavigate();
  const semesters = useSemesters();
  const createUpload = useCreateUpload();
  const manualUpload = useManualUpload();
  const [params] = useSearchParams();
  const [section, setSection] = useState<SectionInput>(() => sectionFromLink(params));
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [isDragging, setDragging] = useState(false);

  if (!token) {
    return (
      <div className="mx-auto max-w-xl space-y-3 p-6">
        <h1 className="text-2xl font-semibold">Share your routine</h1>
        <p className="text-ink-2">Sign in with your university email to upload your section's class routine.</p>
        <Link to="/sign-in" className="btn btn-ink">
          Sign in
        </Link>
      </div>
    );
  }

  const pickFile = (picked: File | undefined) => {
    if (!picked) return;
    const problem = checkFile(picked);
    setFileError(problem);
    setFile(problem ? null : picked);
  };

  const handleDrop = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    setDragging(false);
    pickFile(event.dataTransfer.files[0]);
  };

  const update = (patch: Partial<SectionInput>) => setSection((s) => ({ ...s, ...patch }));
  const isBusy = createUpload.isPending || manualUpload.isPending;
  const failure = createUpload.error ?? manualUpload.error;

  const handleUpload = (event: FormEvent) => {
    event.preventDefault();
    if (!file) {
      setFileError("Choose a PDF first, or enter the rows manually.");
      return;
    }
    createUpload.mutate({ file, section }, { onSuccess: (u) => navigate(`/upload/${u.id}`) });
  };

  const handleManual = (event: FormEvent) => {
    event.preventDefault();
    const form = (event.currentTarget as HTMLElement).closest("form");
    if (form && !form.reportValidity()) return;
    manualUpload.mutate(section, { onSuccess: (u) => navigate(`/upload/${u.id}`) });
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto grid max-w-5xl gap-8 p-4 sm:p-6 lg:grid-cols-[1fr_20rem]">
        <form onSubmit={handleUpload} className="space-y-5">
          <header>
            <p className="eyebrow">Routine upload</p>
            <h1 className="text-2xl font-semibold">Share your section's routine</h1>
            <p className="mt-1 text-sm text-ink-2">
              Every upload is checked before it reaches the map. Student names and IDs are removed, and the PDF is deleted
              after review.
            </p>
          </header>

          <fieldset className="grid gap-3 sm:grid-cols-2">
            <legend className="eyebrow mb-2">Which section is this?</legend>
            <label className="space-y-1 text-sm">
              <span className="block font-semibold">Semester</span>
              <select
                className="field"
                value={section.semester_id ?? ""}
                onChange={(e) => update({ semester_id: e.target.value ? Number(e.target.value) : null })}
              >
                <option value="">Current semester</option>
                {(semesters.data ?? [])
                  .filter((s) => s.status !== "archived")
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
              </select>
            </label>
            <label className="space-y-1 text-sm">
              <span className="block font-semibold">Department</span>
              <input
                className="field uppercase"
                required
                maxLength={32}
                placeholder="CSE"
                value={section.department}
                onChange={(e) => update({ department: e.target.value })}
              />
            </label>
            <label className="space-y-1 text-sm">
              <span className="block font-semibold">Batch</span>
              <input
                className="field"
                maxLength={32}
                placeholder="55"
                value={section.batch}
                onChange={(e) => update({ batch: e.target.value })}
              />
            </label>
            <label className="space-y-1 text-sm">
              <span className="block font-semibold">Section</span>
              <input
                className="field"
                required
                maxLength={32}
                placeholder="A"
                value={section.section_label}
                onChange={(e) => update({ section_label: e.target.value })}
              />
            </label>
          </fieldset>

          <label
            htmlFor="routine-file"
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
            className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-[6px] border-2 border-dashed px-4 py-10 text-center transition-colors ${isDragging ? "border-ink bg-paper-2" : "border-rule hover:bg-paper-2"}`}
          >
            <svg viewBox="0 0 24 24" className="size-8 text-ink-2" aria-hidden="true" fill="none">
              <path d="M12 16V4m0 0-4 4m4-4 4 4M5 15v4h14v-4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span className="font-semibold">{file ? file.name : "Drop the routine PDF here, or tap to choose"}</span>
            <span className="text-xs text-ink-3">PDF with selectable text, up to 4 MB and 10 pages</span>
            <input
              id="routine-file"
              type="file"
              accept="application/pdf,.pdf"
              className="sr-only"
              onChange={(e) => pickFile(e.target.files?.[0])}
            />
          </label>
          {fileError && (
            <p className="text-sm text-occupied" role="alert">
              {fileError}
            </p>
          )}
          {failure && (
            <p className="text-sm text-occupied" role="alert">
              {errorMessage(failure)}
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            <button type="submit" className="btn btn-ink" disabled={isBusy}>
              {createUpload.isPending ? "Uploading…" : "Upload PDF"}
            </button>
            <button type="button" className="btn btn-line" disabled={isBusy} onClick={handleManual}>
              Enter rows manually instead
            </button>
          </div>
          <p className="text-xs text-ink-3">
            Photo or scanned routine? Use manual entry: the reader only understands PDFs with real text.
          </p>
        </form>

        <section aria-labelledby="my-uploads" className="space-y-2">
          <h2 id="my-uploads" className="eyebrow">
            Your uploads
          </h2>
          <MyUploads />
        </section>
      </div>
    </div>
  );
}
