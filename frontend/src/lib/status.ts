import type { RoomState, RoomStatus } from "../api/types";
import { formatDuration, minutesBetween } from "./time";

export type StatusIconName = "check" | "question" | "filled" | "dash" | "lock" | "dots";

/** What a room can look like: an API state, or "pending" while there is no valid answer for it. */
export type DisplayState = RoomState | "pending";

export interface StatusMeta {
  label: string;
  icon: StatusIconName;
  /** CSS colour token for UI. */
  color: string;
  /** Text colour on a filled chip; amber needs dark ink for contrast. */
  ink: string;
  /** Hex for the 3D scene, where CSS variables do not apply. */
  scene: string;
  help: string;
}

export const STATUS_META: Record<DisplayState, StatusMeta> = {
  free: {
    label: "Free",
    icon: "check",
    color: "var(--color-free)",
    ink: "#ffffff",
    scene: "#19763f",
    help: "No scheduled class. Someone may still be using the room.",
  },
  probably_free: {
    label: "Probably free",
    icon: "question",
    color: "var(--color-probably)",
    ink: "#16181d",
    scene: "#d9a21b",
    help: "No class on record, but not every section's routine is in yet.",
  },
  occupied: {
    label: "Occupied",
    icon: "filled",
    color: "var(--color-occupied)",
    ink: "#ffffff",
    scene: "#c8332b",
    help: "A published class, makeup class or booking is on.",
  },
  closed: {
    label: "Closed",
    icon: "lock",
    color: "var(--color-closed)",
    ink: "#ffffff",
    scene: "#4a4f57",
    help: "Holiday, weekend, outside opening hours, or maintenance.",
  },
  unknown: {
    label: "Unknown",
    icon: "dash",
    color: "var(--color-unknown)",
    ink: "#16181d",
    scene: "#a3a7ae",
    help: "No routine is published for this time.",
  },
  pending: {
    label: "Not loaded",
    icon: "dots",
    color: "var(--color-paper-3)",
    ink: "#16181d",
    scene: "#ddd6c7",
    help: "The status for this time has not loaded yet.",
  },
};

export function displayState(status: RoomStatus | undefined): DisplayState {
  return status?.state ?? "pending";
}

export function isFreeLike(state: RoomState): boolean {
  return state === "free" || state === "probably_free";
}

export function freeMinutes(status: RoomStatus, nowTime: string): number | null {
  if (!isFreeLike(status.state) || !status.until) return null;
  return minutesBetween(nowTime, status.until);
}

/** One line a student can act on: "Free until 11:30 · 1 h 30 min". */
export function statusLine(status: RoomStatus, nowTime: string): string {
  switch (status.state) {
    case "free":
    case "probably_free": {
      const label = STATUS_META[status.state].label;
      if (!status.until) return label;
      return `${label} until ${status.until} · ${formatDuration(minutesBetween(nowTime, status.until))}`;
    }
    case "occupied":
      return status.until ? `Occupied until ${status.until}` : "Occupied";
    case "closed":
      return status.until ? `Closed until ${status.until}` : (status.reason ?? "Closed");
    case "unknown":
      return status.reason ?? "No routine data";
  }
}
