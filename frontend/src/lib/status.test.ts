import { describe, expect, test } from "vitest";

import { status } from "../test/fixtures";
import { STATUS_META, freeMinutes, isFreeLike, statusLine } from "./status";

describe("status helpers", () => {
  test("free and probably free count as free-like, nothing else does", () => {
    expect(isFreeLike("free")).toBe(true);
    expect(isFreeLike("probably_free")).toBe(true);
    expect(isFreeLike("unknown")).toBe(false);
    expect(isFreeLike("occupied")).toBe(false);
    expect(isFreeLike("closed")).toBe(false);
  });

  test("free minutes only exist for free rooms with an end", () => {
    expect(freeMinutes(status(1, "free", "12:00"), "10:30")).toBe(90);
    expect(freeMinutes(status(1, "probably_free", null), "10:30")).toBeNull();
    expect(freeMinutes(status(1, "occupied", "12:00"), "10:30")).toBeNull();
  });

  test("status lines say how long a room stays free", () => {
    expect(statusLine(status(1, "free", "12:00"), "10:30")).toBe("Free until 12:00 · 1 h 30 min");
    expect(statusLine(status(1, "probably_free", null), "10:30")).toBe("Probably free");
    expect(statusLine(status(1, "probably_free", "12:00"), "10:30")).toBe("Probably free until 12:00 · 1 h 30 min");
    expect(statusLine(status(1, "occupied", "11:30"), "10:30")).toBe("Occupied until 11:30");
    expect(statusLine(status(1, "occupied", null), "10:30")).toBe("Occupied");
  });

  test("closed and unknown explain why", () => {
    expect(statusLine(status(1, "closed", null, { reason: "Weekend" }), "10:30")).toBe("Weekend");
    expect(statusLine(status(1, "closed", "08:00"), "07:00")).toBe("Closed until 08:00");
    expect(statusLine(status(1, "closed", null), "07:00")).toBe("Closed");
    expect(statusLine(status(1, "unknown", null), "10:30")).toBe("No routine data");
    expect(statusLine(status(1, "unknown", null, { reason: "No active semester" }), "10:30")).toBe("No active semester");
  });

  test("every state has a distinct icon so colour is never the only signal", () => {
    const icons = Object.values(STATUS_META).map((m) => m.icon);
    expect(new Set(icons).size).toBe(icons.length);
  });
});
