/** Campus clock helpers. All room times are campus local time (Asia/Dhaka), whatever the device zone. */

export const CAMPUS_TZ = "Asia/Dhaka";
export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

export interface CampusMoment {
  date: string; // YYYY-MM-DD
  time: string; // HH:MM
}

export interface CampusParts extends CampusMoment {
  weekday: number; // Mon=0 .. Sun=6
}

export function campusParts(at: Date, tz: string = CAMPUS_TZ): CampusParts {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(at);
  const get = (type: Intl.DateTimeFormatPartTypes): string => parts.find((p) => p.type === type)?.value ?? "";
  const date = `${get("year")}-${get("month")}-${get("day")}`;
  return { date, time: `${get("hour")}:${get("minute")}`, weekday: weekdayOf(date) };
}

export function zoneOffset(at: Date, tz: string = CAMPUS_TZ): string {
  const name =
    new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "longOffset" })
      .formatToParts(at)
      .find((p) => p.type === "timeZoneName")?.value ?? "GMT";
  const match = /GMT([+-]\d{2}):?(\d{2})?/.exec(name);
  return match ? `${match[1]}:${match[2] ?? "00"}` : "+00:00";
}

/** ISO timestamp with the campus offset, for the API's `at` parameter. */
export function toAtParam(moment: CampusMoment, tz: string = CAMPUS_TZ): string {
  const probe = new Date(`${moment.date}T${moment.time}:00Z`);
  return `${moment.date}T${moment.time}:00${zoneOffset(probe, tz)}`;
}

const MINUTE_MS = 60_000;

/**
 * Time until `delay` ms past the next full minute. Campus offsets are whole minutes, so UTC works.
 * The target is a fixed point on the clock: asking again just before it never pushes it back.
 */
export function msToNextMinute(at: Date = new Date(), delay = 0): number {
  return MINUTE_MS - ((at.getTime() - delay) % MINUTE_MS);
}

export function weekdayOf(date: string): number {
  const day = new Date(`${date}T12:00:00Z`).getUTCDay(); // Sun=0
  return (day + 6) % 7;
}

export function toMinutes(hhmm: string): number {
  const [hours = "0", minutes = "0"] = hhmm.split(":");
  return Number(hours) * 60 + Number(minutes);
}

export function minutesBetween(from: string, to: string): number {
  return Math.max(0, toMinutes(to) - toMinutes(from));
}

export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

export function formatDateLabel(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  const label = new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1)).toLocaleDateString("en-GB", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
  });
  return `${WEEKDAYS[weekdayOf(date)]} ${label}`;
}
