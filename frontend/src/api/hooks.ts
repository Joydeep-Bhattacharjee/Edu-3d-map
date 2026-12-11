/** TanStack Query hooks over the API. Server state lives here, never in Zustand. */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { tokenSubject, useSession } from "../auth/session";
import type { CampusMoment } from "../lib/time";
import { msToNextMinute, toAtParam } from "../lib/time";
import { api } from "./client";
import { OFFLINE_MAX_AGE_MS } from "./offlineCache";
import type {
  AuditEntry,
  Availability,
  Building,
  Campus,
  Conflict,
  CoverageReport,
  Footprint,
  Me,
  Override,
  OverrideKind,
  Report,
  Room,
  Routine,
  RowFields,
  Schedule,
  SectionList,
  Semester,
  Upload,
  UploadSummary,
  UserRow,
} from "./types";

/** "Now" refreshes just after each minute. A random delay spreads the phones of a whole campus. */
const REFRESH_DELAY_MS = 300 + Math.random() * 2_700;

export function useCampuses() {
  return useQuery({ queryKey: ["campuses"], queryFn: () => api<Campus[]>("/campuses"), staleTime: 10 * 60_000, gcTime: OFFLINE_MAX_AGE_MS });
}

export function useSemesters() {
  const token = useSession((s) => s.token);
  return useQuery({ queryKey: ["semesters", Boolean(token)], queryFn: () => api<Semester[]>("/semesters") });
}

/**
 * Room states at one moment. No placeholder data on purpose: statuses for 10:00 must never
 * stand in for 14:00 while the new answer loads. Rooms show "Not loaded" until it arrives.
 */
export function useAvailability(campus: string, moment: CampusMoment | null, semesterId: number | null) {
  const at = moment ? toAtParam(moment) : null;
  return useQuery({
    queryKey: ["availability", campus, at ?? "now", semesterId],
    queryFn: ({ signal }) =>
      api<Availability>("/availability", { query: { campus, at, semester: semesterId }, signal }),
    refetchInterval: moment ? false : () => msToNextMinute(new Date(), REFRESH_DELAY_MS),
    staleTime: 20_000,
    // "Now" stays in memory, and so in the offline copy, after leaving the page.
    ...(moment ? {} : { gcTime: OFFLINE_MAX_AGE_MS }),
  });
}

/** "failed": nothing to show. "stale": the last answer is shown but a refresh failed. */
export type AvailabilityProblem = "failed" | "stale" | null;

export function availabilityProblem(query: { isError: boolean; data: unknown }): AvailabilityProblem {
  if (!query.isError) return null;
  return query.data ? "stale" : "failed";
}

export function useSchedule(roomId: number | null, date: string, semesterId: number | null) {
  return useQuery({
    queryKey: ["schedule", roomId, date, semesterId],
    queryFn: () => api<Schedule>(`/rooms/${roomId}/schedule`, { query: { date, semester: semesterId } }),
    enabled: roomId !== null,
  });
}

export function useSections(campus: string) {
  return useQuery({
    queryKey: ["sections", campus],
    queryFn: () => api<SectionList>("/sections", { query: { campus } }),
    gcTime: OFFLINE_MAX_AGE_MS,
  });
}

/** One section's next seven days. Not cached by date: offline, yesterday's answer still has six of them. */
export function useRoutine(sectionId: number) {
  return useQuery({
    queryKey: ["routine", sectionId],
    queryFn: () => api<Routine>(`/sections/${sectionId}/routine`),
    gcTime: OFFLINE_MAX_AGE_MS,
  });
}

export function useMe() {
  const token = useSession((s) => s.token);
  return useQuery({ queryKey: ["me", tokenSubject(token)], queryFn: () => api<Me>("/me"), enabled: Boolean(token), retry: false });
}

export function useReport() {
  return useMutation({
    mutationFn: (body: { room_id: number; note: string }) => api<Report>("/reports", { method: "POST", json: body }),
  });
}

// ------------------------------------------------------------------ uploads

export interface SectionInput {
  semester_id: number | null;
  department: string;
  batch: string;
  section_label: string;
}

export function useMyUploads(enabled: boolean) {
  return useQuery({ queryKey: ["uploads", "mine"], queryFn: () => api<UploadSummary[]>("/uploads"), enabled });
}

export function useUpload(id: number) {
  return useQuery({
    queryKey: ["upload", id],
    queryFn: () => api<Upload>(`/uploads/${id}`),
    enabled: Number.isInteger(id) && id > 0,
    refetchInterval: (query) => (query.state.data?.status === "parsing" ? 1500 : false),
  });
}

export function useCreateUpload() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ file, section }: { file: File; section: SectionInput }) => {
      const form = new FormData();
      form.set("file", file);
      form.set("department", section.department);
      form.set("batch", section.batch);
      form.set("section_label", section.section_label);
      if (section.semester_id !== null) form.set("semester_id", String(section.semester_id));
      return api<Upload>("/uploads", { method: "POST", form });
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ["uploads"] }),
  });
}

export function useManualUpload() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (section: SectionInput) => api<Upload>("/uploads/manual", { method: "POST", json: section }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["uploads"] }),
  });
}

export function usePatchRows(id: number) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: { rows: (RowFields & { id?: number })[]; submit: boolean }) =>
      api<Upload>(`/uploads/${id}/rows`, { method: "PATCH", json: body }),
    onSuccess: (upload) => client.setQueryData(["upload", id], upload),
    onSettled: () => client.invalidateQueries({ queryKey: ["upload", id] }),
  });
}

// ------------------------------------------------------------------ moderation

/** Answers that change with the published classes. */
const ROUTINE_KEYS = [["availability"], ["schedule"], ["routine"], ["sections"], ["coverage"]];

function useInvalidating<TVars, TResult>(fn: (vars: TVars) => Promise<TResult>, keys: string[][]) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: fn,
    // After a refusal as well: it often means that the screen was out of date.
    onSettled: (_result, error) => {
      const refreshed = Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey })));
      return error ? undefined : refreshed; // the message must not wait for it
    },
  });
}

export function useUploadQueue() {
  return useQuery({
    queryKey: ["uploads", "queue"],
    queryFn: () => api<UploadSummary[]>("/uploads", { query: { mine: false, status: "submitted" } }),
  });
}

export function useReview() {
  return useInvalidating(
    /** removes: how many published classes the moderator was shown to go. The API checks it. */
    ({ id, action, note, removes }: { id: number; action: "approve" | "reject"; note?: string; removes: number }) =>
      api<{ status: string; counts: Record<string, number> }>(`/uploads/${id}/review`, {
        method: "POST",
        json: { action, note: note || null, removes },
      }),
    [["uploads"], ["upload"], ["conflicts"], ...ROUTINE_KEYS],
  );
}

export function useConflicts() {
  return useQuery({ queryKey: ["conflicts"], queryFn: () => api<Conflict[]>("/moderation/conflicts") });
}

export function useResolveConflict() {
  return useInvalidating(
    ({ rowId, action }: { rowId: number; action: "keep_existing" | "use_new" }) =>
      api<void>(`/moderation/conflicts/${rowId}`, { method: "POST", json: { action } }),
    [["conflicts"], ...ROUTINE_KEYS],
  );
}

export function useReports(status: string) {
  return useQuery({ queryKey: ["reports", status], queryFn: () => api<Report[]>("/moderation/reports", { query: { status } }) });
}

export function useUpdateReport() {
  return useInvalidating(
    ({ id, status }: { id: number; status: Report["status"] }) =>
      api<Report>(`/moderation/reports/${id}`, { method: "PATCH", json: { status } }),
    [["reports"]],
  );
}

export interface OverrideInput {
  room_id: number;
  on_date: string;
  kind: OverrideKind;
  start_time: string | null;
  end_time: string | null;
  session_id: number | null;
  course_code: string | null;
  note: string | null;
}

export function useOverrides(fromDate: string) {
  return useQuery({
    queryKey: ["overrides", fromDate],
    queryFn: () => api<Override[]>("/moderation/overrides", { query: { from_date: fromDate } }),
  });
}

export function useCreateOverride() {
  return useInvalidating(
    (body: OverrideInput) => api<Override>("/moderation/overrides", { method: "POST", json: body }),
    [["overrides"], ["availability"], ["schedule"], ["routine"]],
  );
}

export function useDeleteOverride() {
  return useInvalidating(
    (id: number) => api<void>(`/moderation/overrides/${id}`, { method: "DELETE" }),
    [["overrides"], ["availability"], ["schedule"], ["routine"]],
  );
}

// ------------------------------------------------------------------ admin

/** What an admin sets on a semester. Its calendar is fixed once it exists. */
export type SemesterInput = Pick<Semester, "name" | "starts_on" | "ends_on" | "weekend_days" | "opens_at" | "closes_at">;

export function useCreateSemester() {
  return useInvalidating(
    (body: SemesterInput & { calendar: string }) => api<Semester>("/admin/semesters", { method: "POST", json: body }),
    [["semesters"]],
  );
}

export function usePatchSemester() {
  return useInvalidating(
    ({ id, ...body }: { id: number } & Partial<SemesterInput & Pick<Semester, "status">>) =>
      api<Semester>(`/admin/semesters/${id}`, { method: "PATCH", json: body }),
    [["semesters"], ...ROUTINE_KEYS],
  );
}

export function useAddHoliday() {
  return useInvalidating(
    ({ semesterId, on_date, name }: { semesterId: number; on_date: string; name: string }) =>
      api<Semester>(`/admin/semesters/${semesterId}/holidays`, { method: "POST", json: { on_date, name } }),
    [["semesters"], ...ROUTINE_KEYS],
  );
}

export function useRemoveHoliday() {
  return useInvalidating(
    ({ semesterId, holidayId }: { semesterId: number; holidayId: number }) =>
      api<void>(`/admin/semesters/${semesterId}/holidays/${holidayId}`, { method: "DELETE" }),
    [["semesters"], ...ROUTINE_KEYS],
  );
}

export function useCsvImport(kind: "master" | "sections") {
  return useInvalidating(
    ({ semesterId, file }: { semesterId: number; file: File }) => {
      const form = new FormData();
      form.set("file", file);
      if (kind === "master") {
        form.set("semester_id", String(semesterId));
        return api<{ counts: Record<string, number> }>("/admin/import", { method: "POST", form });
      }
      return api<{ counts: Record<string, number> }>(`/admin/semesters/${semesterId}/sections`, { method: "POST", form });
    },
    [["semesters"], ["conflicts"], ...ROUTINE_KEYS],
  );
}

export function useCoverage(semesterId: number | null) {
  return useQuery({
    queryKey: ["coverage", semesterId],
    queryFn: () => api<CoverageReport>("/admin/coverage", { query: { semester_id: semesterId } }),
    enabled: semesterId !== null,
  });
}

export type CampusInput = Pick<Campus, "name" | "calendar">;

export function useCreateCampus() {
  return useInvalidating(
    (body: CampusInput & { slug: string }) => api<Campus>("/admin/campuses", { method: "POST", json: body }),
    [["campuses"]],
  );
}

export function usePatchCampus() {
  return useInvalidating(
    ({ id, ...body }: { id: number } & Partial<CampusInput>) => api<Campus>(`/admin/campuses/${id}`, { method: "PATCH", json: body }),
    [["campuses"], ...ROUTINE_KEYS],
  );
}

export interface BuildingInput {
  name: string;
  departments: string[];
  /** Floors can be added, not removed. */
  floors: number;
  footprint: Footprint | null;
  model_url: string | null;
}

export function useCreateBuilding() {
  return useInvalidating(
    (body: BuildingInput & { campus_id: number; code: string }) => api<{ id: number }>("/admin/buildings", { method: "POST", json: body }),
    [["campuses"], ...ROUTINE_KEYS],
  );
}

export function usePatchBuilding() {
  return useInvalidating(
    ({ id, ...body }: { id: number } & Partial<BuildingInput>) => api<Building>(`/admin/buildings/${id}`, { method: "PATCH", json: body }),
    [["campuses"], ...ROUTINE_KEYS],
  );
}

export interface RoomInput {
  code: string;
  type: string;
  capacity: number | null;
}

export function useCreateRoom() {
  return useInvalidating(
    (body: RoomInput & { floor_id: number }) => api<Room>("/admin/rooms", { method: "POST", json: body }),
    [["campuses"], ["availability"]],
  );
}

export function usePatchRoom() {
  return useInvalidating(
    ({ id, ...body }: Partial<RoomInput> & { id: number }) => api<Room>(`/admin/rooms/${id}`, { method: "PATCH", json: body }),
    [["campuses"]],
  );
}

export function useDeleteRoom() {
  return useInvalidating((id: number) => api<void>(`/admin/rooms/${id}`, { method: "DELETE" }), [["campuses"], ["aliases"], ["availability"]]);
}

export function useAliases(campusId: number | null) {
  return useQuery({
    queryKey: ["aliases", campusId],
    queryFn: () => api<{ campus_id: number; alias: string; room_id: number }[]>("/admin/aliases", { query: { campus_id: campusId } }),
    enabled: campusId !== null,
  });
}

export function useAddAlias() {
  return useInvalidating(
    (body: { campus_id: number; alias: string; room_id: number }) => api("/admin/aliases", { method: "POST", json: body }),
    [["aliases"]],
  );
}

export function useRemoveAlias() {
  return useInvalidating(
    ({ campus_id, alias }: { campus_id: number; alias: string }) =>
      api<void>("/admin/aliases", { method: "DELETE", query: { campus_id, alias } }),
    [["aliases"]],
  );
}

export function useAudit() {
  return useQuery({ queryKey: ["audit"], queryFn: () => api<AuditEntry[]>("/admin/audit", { query: { limit: 200 } }) });
}

export function useUsers() {
  return useQuery({ queryKey: ["users"], queryFn: () => api<UserRow[]>("/admin/users") });
}

export function useSetRole() {
  return useInvalidating(
    ({ id, role }: { id: number; role: UserRow["role"] }) => api<UserRow>(`/admin/users/${id}`, { method: "PATCH", json: { role } }),
    [["users"], ["audit"]],
  );
}
