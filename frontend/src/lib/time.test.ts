import { describe, expect, test } from "vitest";

import {
  campusParts,
  formatDateLabel,
  formatDuration,
  minutesBetween,
  msToNextMinute,
  toAtParam,
  toMinutes,
  weekdayOf,
  zoneOffset,
} from "./time";

describe("campus clock", () => {
  test("reads campus time in Asia/Dhaka whatever the device zone", () => {
    const parts = campusParts(new Date("2026-12-06T04:30:00Z"));
    expect(parts).toEqual({ date: "2026-12-06", time: "10:30", weekday: 6 });
  });

  test("rolls over to the next campus day before UTC midnight", () => {
    expect(campusParts(new Date("2026-12-06T19:15:00Z"))).toMatchObject({ date: "2026-12-07", time: "01:15", weekday: 0 });
  });

  test("Dhaka offset is +06:00", () => {
    expect(zoneOffset(new Date("2026-06-01T00:00:00Z"))).toBe("+06:00");
  });

  test("builds the API at parameter with the campus offset", () => {
    expect(toAtParam({ date: "2026-12-06", time: "10:30" })).toBe("2026-12-06T10:30:00+06:00");
  });

  test("weekday is Monday=0 to Sunday=6", () => {
    expect(weekdayOf("2026-12-07")).toBe(0);
    expect(weekdayOf("2026-12-11")).toBe(4);
    expect(weekdayOf("2026-12-13")).toBe(6);
  });
});

describe("durations", () => {
  test("converts HH:MM to minutes", () => {
    expect(toMinutes("00:00")).toBe(0);
    expect(toMinutes("13:45")).toBe(825);
  });

  test("never returns a negative gap", () => {
    expect(minutesBetween("10:30", "12:00")).toBe(90);
    expect(minutesBetween("12:00", "11:00")).toBe(0);
  });

  test("formats durations for people", () => {
    expect(formatDuration(45)).toBe("45 min");
    expect(formatDuration(60)).toBe("1 h");
    expect(formatDuration(90)).toBe("1 h 30 min");
  });

  test("labels a date with its weekday", () => {
    expect(formatDateLabel("2026-12-06")).toBe("Sun 6 Dec");
  });
});

test("the next campus minute is never more than a minute away", () => {
  expect(msToNextMinute(new Date("2026-12-06T04:30:00.000Z"))).toBe(60_000);
  expect(msToNextMinute(new Date("2026-12-06T04:30:59.250Z"))).toBe(750);
  // Two seconds past the minute, asked exactly on the minute: two seconds, not sixty-two.
  expect(msToNextMinute(new Date("2026-12-06T04:30:00.000Z"), 2_000)).toBe(2_000);
  expect(msToNextMinute(new Date("2026-12-06T04:30:03.000Z"), 2_000)).toBe(59_000);
});
