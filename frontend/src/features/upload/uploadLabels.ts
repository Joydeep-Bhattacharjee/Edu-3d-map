import type { Section, UploadStatus } from "../../api/types";
import { CAMPUS_TZ } from "../../lib/time";

export const UPLOAD_STATUS_TEXT: Record<UploadStatus, string> = {
  parsing: "Reading the PDF…",
  parsed: "Check the rows",
  failed: "Could not read",
  submitted: "Waiting for a moderator",
  approved: "Published",
  auto_published: "Published (matched existing)",
  rejected: "Rejected",
};

export const UPLOAD_STATUS_TONE: Record<UploadStatus, string> = {
  parsing: "text-ink-2",
  parsed: "text-probably-ink",
  failed: "text-occupied",
  submitted: "text-ink-2",
  approved: "text-free",
  auto_published: "text-free",
  rejected: "text-occupied",
};

export function sectionLabel(section: Section | null): string {
  if (!section) return "Unknown section";
  return [section.department, section.batch, section.label].filter(Boolean).join(" · ");
}

export function formatStamp(iso: string): string {
  return new Date(iso).toLocaleString("en-GB", {
    timeZone: CAMPUS_TZ,
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}
