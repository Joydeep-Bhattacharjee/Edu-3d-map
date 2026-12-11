import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import type { Routine, RoutineClass } from "../../api/types";
import { campusParts } from "../../lib/time";
import { useMapStore } from "../../store/mapStore";
import { AVAILABILITY, CAMPUS } from "../../test/fixtures";
import { renderWithProviders, stubApi } from "../../test/renderWithProviders";
import RoutinePage from "./RoutinePage";

const SECTIONS = [
  { id: 5, department: "CSE", batch: "55", label: "A", classes: 4 },
  { id: 6, department: "EEE", batch: "31", label: "B", classes: 0 },
];
const STORAGE_KEY = "campus-twin-my-section";

function cls(courseCode: string, start: string, extra: Partial<RoutineClass> = {}): RoutineClass {
  return {
    start,
    end: "23:59",
    kind: "class",
    course_code: courseCode,
    teacher: null,
    session_id: 1,
    override_id: null,
    disputed: false,
    cancelled: false,
    note: null,
    room_id: 3,
    room_closed: false,
    ...extra,
  };
}

const today = campusParts(new Date()).date;
const ROUTINE: Routine = {
  section: { id: 5, department: "CSE", batch: "55", label: "A", is_expected: true },
  semester: AVAILABILITY.semester!,
  days: [
    {
      on_date: today,
      closed_reason: null,
      classes: [cls("CSE101", "08:30", { cancelled: true }), cls("CSE102", "10:00", { room_closed: true }), cls("CSE103", "14:00", { kind: "makeup", override_id: 8 })],
    },
    { on_date: "2030-01-01", closed_reason: "Holiday: New Year", classes: [cls("CSE104", "08:30")] },
    { on_date: "2030-01-02", closed_reason: null, classes: [] },
  ],
};

function renderPage(semester: unknown = AVAILABILITY.semester, routine: Routine = ROUTINE) {
  stubApi({ "/campuses": [CAMPUS], "/sections": { semester, sections: semester ? SECTIONS : [] }, "/sections/5/routine": routine });
  return renderWithProviders(<RoutinePage />, { route: "/routine" });
}

beforeEach(() => useMapStore.setState(useMapStore.getInitialState(), true));
afterEach(() => vi.unstubAllGlobals());

describe("My routine", () => {
  test("remembers the chosen section by name", async () => {
    const user = userEvent.setup();
    const view = renderPage();
    await user.selectOptions(await screen.findByLabelText("Your section"), "CSE 55 A");
    expect(await screen.findByText("CSE102")).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "")).toEqual({ department: "CSE", batch: "55", label: "A" });
    view.unmount();
    renderPage();
    expect(await screen.findByText("CSE102")).toBeInTheDocument();
  });

  test("tells what is different this week", async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(SECTIONS[0]));
    renderPage();
    const day = await screen.findByRole("region", { name: /^Today/ });
    expect(within(day).getByText("Cancelled")).toBeInTheDocument();
    expect(within(day).getByText(/room is closed/)).toBeInTheDocument();
    expect(within(day).getByText(/Check that it is for your section/)).toBeInTheDocument();
    expect(screen.getByText("Holiday: New Year")).toBeInTheDocument();
    expect(screen.queryByText("CSE104")).not.toBeInTheDocument();
    expect(screen.getByText("No classes")).toBeInTheDocument();
  });

  test("a room opens on the map", async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(SECTIONS[0]));
    const user = userEvent.setup();
    renderPage();
    const [room] = await screen.findAllByRole("button", { name: "AB1-201, show on the map" });
    await user.click(room as HTMLElement);
    expect(useMapStore.getState()).toMatchObject({ campus: "main", buildingId: 10, floorId: 101, roomId: 3 });
  });

  test("a section without a routine is asked to share it", async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(SECTIONS[1]));
    renderPage();
    expect(await screen.findByText("Nobody has shared the routine of EEE 31 B yet.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Upload this routine" })).toHaveAttribute("href", "/upload?department=EEE&batch=31&section=B");
  });

  test("a section that left the list and damaged storage both ask again", async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ department: "BBA", batch: "1", label: "Z" }));
    const view = renderPage();
    expect(await screen.findByText(/BBA 1 Z is not in this semester's list/)).toBeInTheDocument();
    view.unmount();
    localStorage.setItem(STORAGE_KEY, "{oops");
    renderPage();
    expect(await screen.findByLabelText("Your section")).toHaveValue("");
  });

  test("yesterday's answer still shows the days that are left", async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(SECTIONS[0]));
    const old = { on_date: "2020-01-01", closed_reason: null, classes: [cls("CSE001", "08:30")] };
    renderPage(AVAILABILITY.semester, { ...ROUTINE, days: [old, ...ROUTINE.days] });
    expect(await screen.findByText("CSE102")).toBeInTheDocument();
    expect(screen.queryByText("CSE001")).not.toBeInTheDocument();
  });

  test("says when no semester is running", async () => {
    renderPage(null);
    expect(await screen.findByText(/No semester is running today/)).toBeInTheDocument();
  });
});
