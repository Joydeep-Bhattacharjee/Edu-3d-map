import type { Availability, Campus, ClassSession, Room, RoomState, RoomStatus, Semester } from "../api/types";

function room(id: number, floorId: number, buildingId: number, code: string, type = "classroom"): Room {
  return { id, floor_id: floorId, building_id: buildingId, code, type, capacity: 40, mesh_name: `MESH_${code}`, layout: null };
}

export const CAMPUS: Campus = {
  id: 1,
  slug: "main",
  name: "Main Campus",
  calendar: "default",
  site: null,
  buildings: [
    {
      id: 10,
      code: "AB1",
      name: "Academic Building 1",
      model_url: null,
      is_placeholder: false,
      footprint: { x: -28, z: 0, w: 40, d: 18, rotation: 0 },
      departments: ["CSE"],
      floors: [
        { id: 100, level: 0, name: "Ground floor", rooms: [room(1, 100, 10, "101"), room(2, 100, 10, "102", "lab")] },
        { id: 101, level: 1, name: null, rooms: [room(3, 101, 10, "201"), room(4, 101, 10, "202")] },
      ],
    },
    {
      id: 11,
      code: "AB2",
      name: "Academic Building 2",
      model_url: null,
      is_placeholder: false,
      footprint: null,
      departments: [],
      floors: [{ id: 110, level: 0, name: null, rooms: [room(5, 110, 11, "301")] }],
    },
  ],
};

export function status(roomId: number, state: RoomState, until: string | null = null, extra: Partial<RoomStatus> = {}): RoomStatus {
  return { room_id: roomId, mesh_name: `M${roomId}`, state, until, current: null, next: null, disputed: false, reason: null, ...extra };
}

export const STATUSES: RoomStatus[] = [
  status(1, "free", "12:00"),
  status(2, "occupied", "11:30", {
    current: {
      start: "10:00",
      end: "11:30",
      kind: "class",
      course_code: "CSE101",
      teacher: null,
      session_id: 9,
      override_id: null,
      disputed: false,
      cancelled: false,
      note: null,
    },
  }),
  status(3, "free", "16:00"),
  status(4, "probably_free", null),
  status(5, "closed", null, { reason: "Weekend" }),
];

export const AVAILABILITY: Availability = {
  campus: "main",
  at: "2026-12-06T10:30:00+06:00",
  semester: { id: 1, name: "Fall 2026", status: "active", starts_on: "2026-09-01", ends_on: "2026-12-31", has_master_routine: false },
  rooms: STATUSES,
  counts: { free: 2, probably_free: 1, occupied: 1, closed: 1, unknown: 0 },
  coverage: [],
};

export const SEMESTER: Semester = {
  id: 1,
  name: "Fall 2026",
  status: "active",
  starts_on: "2026-09-01",
  ends_on: "2026-12-31",
  has_master_routine: false,
  calendar: "default",
  weekend_days: [4, 5],
  opens_at: "08:00",
  closes_at: "18:00",
  holidays: [{ id: 7, on_date: "2026-12-16", name: "Victory Day" }],
};

export function session(id: number, courseCode: string, extra: Partial<ClassSession> = {}): ClassSession {
  return {
    id,
    room_id: 1,
    weekday: 6,
    start_time: "08:30",
    end_time: "10:00",
    course_code: courseCode,
    teacher: null,
    status: "published",
    confirmations: 1,
    source: "upload",
    ...extra,
  };
}
