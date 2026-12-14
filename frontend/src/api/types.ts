/** Shapes returned by the Campus Twin API (/api/v1). Times are "HH:MM" in campus time. */

export type RoomState = "occupied" | "free" | "probably_free" | "unknown" | "closed";
export const ROOM_STATES: readonly RoomState[] = ["free", "probably_free", "occupied", "closed", "unknown"];

export type Role = "student" | "moderator" | "admin";

export interface RoomLayout {
  x: number;
  z: number;
  w: number;
  d: number;
}

export interface Footprint {
  x: number;
  z: number;
  w: number;
  d: number;
  rotation?: number;
  /** How high the ground floor stands above the campus, in metres. */
  base?: number;
}

export interface Room {
  id: number;
  floor_id: number;
  building_id: number;
  code: string;
  type: string;
  capacity: number | null;
  mesh_name: string;
  layout: RoomLayout | null;
}

export interface Floor {
  id: number;
  level: number;
  name: string | null;
  rooms: Room[];
}

export interface Building {
  id: number;
  code: string;
  name: string;
  model_url: string | null;
  footprint: Footprint | null;
  /** Made up for development, with its rooms and classes. */
  is_placeholder: boolean;
  departments: string[];
  floors: Floor[];
}

/** A named place on the map, in metres: x east, y up, z south. */
export interface Landmark {
  name: string;
  x: number;
  y: number;
  z: number;
}

/** A place inside a building, by the building's code and the floor's level. */
export interface CampusPlace {
  name: string;
  category: string;
  building: string;
  level: number;
}

/** A spot with photos taken there: x east, y eye height, z south, in metres. */
export interface TourStop {
  name: string;
  area: string;
  building: string | null;
  level: number;
  x: number;
  y: number;
  z: number;
  look: [number, number, number];
  photos: string[];
  /** What a photo shows, by photo. Missing from campus data saved offline before captions existed. */
  captions?: Record<string, string>;
}

export interface CampusSite {
  model_url: string;
  title: string | null;
  photo: string | null;
  attribution: string | null;
  places: CampusPlace[];
  tour: TourStop[];
  /** Where one can walk (see features/map/walkGrid.ts), and the tour stop where a walk starts. Missing from campus data saved offline before walks existed. */
  walk?: { url: string; start: string } | null;
  note: string | null;
  /** From the campus toward the camera, when the map opens. */
  view: [number, number, number] | null;
  landmarks: Landmark[];
}

export interface Campus {
  id: number;
  slug: string;
  name: string;
  calendar: string;
  site: CampusSite | null;
  buildings: Building[];
}

export type BlockKind = "class" | "makeup" | "booking" | "closure";

export interface Block {
  start: string;
  end: string;
  kind: BlockKind;
  course_code: string | null;
  teacher: string | null;
  session_id: number | null;
  override_id: number | null;
  disputed: boolean;
  cancelled: boolean;
  note: string | null;
}

export interface RoomStatus {
  room_id: number;
  mesh_name: string;
  state: RoomState;
  until: string | null;
  current: Block | null;
  next: Block | null;
  disputed: boolean;
  reason: string | null;
}

export interface SemesterRef {
  id: number;
  name: string;
  status: "draft" | "active" | "archived";
  starts_on: string;
  ends_on: string;
  has_master_routine: boolean;
}

export interface Holiday {
  id: number;
  on_date: string;
  name: string;
}

export interface Semester extends SemesterRef {
  calendar: string;
  weekend_days: number[];
  opens_at: string;
  closes_at: string;
  holidays: Holiday[];
}

export interface BuildingCoverage {
  building_id: number;
  published: number;
  expected: number;
  ratio: number | null;
  confident: boolean;
}

export interface Availability {
  campus: string;
  at: string;
  semester: SemesterRef | null;
  rooms: RoomStatus[];
  counts: Record<RoomState, number>;
  coverage: BuildingCoverage[];
}

export interface Schedule {
  room_id: number;
  on_date: string;
  semester: SemesterRef | null;
  closed_reason: string | null;
  opens_at: string | null;
  closes_at: string | null;
  blocks: Block[];
}

export interface Me {
  id: number;
  email: string;
  role: Role;
}

export type UploadStatus =
  | "parsing"
  | "parsed"
  | "failed"
  | "submitted"
  | "approved"
  | "auto_published"
  | "rejected";

export type RowIssue =
  | "missing_field"
  | "invalid_day"
  | "invalid_time"
  | "unmatched_room"
  | "ambiguous_room"
  | "room_inferred"
  | "outside_hours"
  | "other_section"
  | "conflict"
  | "conflict_rejected"
  | "superseded";

export interface RowFields {
  weekday: number | null;
  start: string | null;
  end: string | null;
  course_code: string | null;
  section: string | null;
  room_text: string | null;
  room_id: number | null;
  teacher: string | null;
}

export interface ParsedFields extends RowFields {
  /** For an ambiguous room: the rooms its text can mean. */
  room_candidates: number[];
}

export interface ParsedRow {
  id: number;
  row_index: number;
  /** What the PDF said. Empty once the upload is reviewed. */
  raw_text: string;
  fields: ParsedFields;
  session_id: number | null;
  issue: RowIssue | null;
}

export interface Section {
  id: number;
  department: string;
  batch: string;
  label: string;
  is_expected: boolean;
}

/** What approving an upload does to the section's published routine. */
export interface RoutineChange {
  current: number;
  removed: ClassSession[];
  open_conflicts: number;
}

export interface Upload {
  id: number;
  status: UploadStatus;
  semester_id: number;
  section: Section | null;
  error: string | null;
  created_at: string;
  reviewed_at: string | null;
  review_note: string | null;
  has_file: boolean;
  uploader_email: string | null;
  /** Staff only: sections that already have every one of these classes, when the claimed one has none. */
  copied_from: Section[];
  /** Staff only, while the upload waits for review. */
  change: RoutineChange | null;
  rows: ParsedRow[];
}

export interface UploadSummary {
  id: number;
  status: UploadStatus;
  semester_id: number;
  section: Section | null;
  created_at: string;
  row_count: number;
  issue_count: number;
}

export interface ClassSession {
  id: number;
  room_id: number;
  weekday: number;
  start_time: string;
  end_time: string;
  course_code: string;
  teacher: string | null;
  status: string;
  confirmations: number;
  source: string;
}

export interface Conflict {
  row: ParsedRow;
  upload_id: number;
  section: Section | null;
  /** Every published class in the way. */
  existing: ClassSession[];
}

/** A section of the running semester. classes is 0 when nobody has uploaded its routine. */
export interface ListedSection {
  id: number;
  department: string;
  batch: string;
  label: string;
  classes: number;
}

export interface SectionList {
  semester: SemesterRef | null;
  sections: ListedSection[];
}

export interface RoutineClass extends Block {
  room_id: number;
  room_closed: boolean;
}

export interface RoutineDay {
  on_date: string;
  closed_reason: string | null;
  classes: RoutineClass[];
}

export interface Routine {
  section: Section;
  semester: SemesterRef;
  days: RoutineDay[];
}

export type OverrideKind = "closure" | "makeup" | "booking" | "cancellation";

export interface Override {
  id: number;
  room_id: number;
  session_id: number | null;
  on_date: string;
  start_time: string | null;
  end_time: string | null;
  kind: OverrideKind;
  course_code: string | null;
  note: string | null;
}

export interface Report {
  id: number;
  room_id: number;
  note: string;
  status: "open" | "resolved" | "dismissed";
  created_at: string;
}

export interface CoverageReport {
  semester_id: number;
  has_master_routine: boolean;
  threshold: number;
  min_section_classes: number;
  buildings: (BuildingCoverage & {
    building: string;
    campus: string;
    departments: string[];
    has_classes: boolean;
    missing_departments: string[];
  })[];
  /** thin: has classes, but too few to count as published. */
  sections: { id: number; department: string; batch: string; label: string; published: boolean; classes: number; thin: boolean }[];
}

export interface AuditEntry {
  id: number;
  actor_id: number | null;
  actor_email: string | null;
  action: string;
  target: string;
  detail: Record<string, unknown> | null;
  at: string;
}

export interface UserRow {
  id: number;
  email: string;
  role: Role;
  created_at: string;
}
