import { useState } from "react";
import type { FormEvent } from "react";
import { Link } from "react-router";

import { errorMessage } from "../../api/client";
import { useReport } from "../../api/hooks";
import { useSession } from "../../auth/session";

const MIN_NOTE = 3;
const MAX_NOTE = 500;

/** "This is wrong" (PRD F6): goes to the moderation queue, never changes the map directly. */
export function ReportForm({ roomId, roomLabel }: { roomId: number; roomLabel: string }) {
  const token = useSession((s) => s.token);
  const report = useReport();
  const [isOpen, setOpen] = useState(false);
  const [note, setNote] = useState("");

  if (!token) {
    return (
      <p className="text-sm text-ink-2">
        Wrong status?{" "}
        <Link to="/sign-in" className="font-semibold underline">
          Sign in
        </Link>{" "}
        to report it.
      </p>
    );
  }

  if (report.isSuccess) {
    return <p className="text-sm text-free" role="status">Thanks. A moderator will check {roomLabel}.</p>;
  }

  if (!isOpen) {
    return (
      <button type="button" className="btn btn-ghost px-0 text-sm underline" onClick={() => setOpen(true)}>
        Report a wrong status
      </button>
    );
  }

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = note.trim();
    if (trimmed.length < MIN_NOTE) return;
    report.mutate({ room_id: roomId, note: trimmed });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-2">
      <label htmlFor={`report-${roomId}`} className="eyebrow">
        What is wrong?
      </label>
      <textarea
        id={`report-${roomId}`}
        className="field min-h-20"
        maxLength={MAX_NOTE}
        required
        minLength={MIN_NOTE}
        placeholder="e.g. Class moved to 405 since last week"
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      {report.isError && (
        <p className="text-sm text-occupied" role="alert">
          {errorMessage(report.error)}
        </p>
      )}
      <div className="flex gap-2">
        <button type="submit" className="btn btn-ink" disabled={report.isPending}>
          {report.isPending ? "Sending…" : "Send report"}
        </button>
        <button type="button" className="btn btn-line" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}
