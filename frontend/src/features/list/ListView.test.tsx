import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { useMapStore } from "../../store/mapStore";
import { AVAILABILITY, CAMPUS } from "../../test/fixtures";
import { renderWithProviders, stubApi } from "../../test/renderWithProviders";
import { ListView } from "./ListView";

const SCHEDULE = {
  room_id: 1,
  on_date: "2026-12-06",
  semester: AVAILABILITY.semester,
  closed_reason: null,
  opens_at: "08:00",
  closes_at: "18:00",
  blocks: [
    {
      start: "12:00",
      end: "13:30",
      kind: "class",
      course_code: "CSE220",
      teacher: null,
      session_id: 3,
      override_id: null,
      disputed: false,
      cancelled: false,
      note: null,
    },
  ],
};

beforeEach(() => {
  useMapStore.setState({ ...useMapStore.getInitialState(), moment: { date: "2026-12-06", time: "10:30" } }, true);
  stubApi({ "/campuses": [CAMPUS], "/availability": AVAILABILITY, "/semesters": [], "/rooms/1/schedule": SCHEDULE });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function tableRooms(): string[] {
  return within(screen.getByRole("table"))
    .getAllByRole("rowheader")
    .map((cell) => cell.textContent ?? "");
}

async function renderLoaded(route = "/list") {
  renderWithProviders(<ListView />, { route });
  await screen.findByText("5 rooms");
  await waitFor(() => expect(tableRooms()[0]).toBe("AB1-201"));
}

describe("ListView", () => {
  test("lists free rooms first, longest free first", async () => {
    await renderLoaded();
    expect(tableRooms()).toEqual(["AB1-201", "AB1-101", "AB1-202", "AB1-102", "AB2-301"]);
    expect(screen.getAllByText("Free until 16:00 · 5 h 30 min").length).toBeGreaterThan(0);
  });

  test("filters by status, building, floor, type and free gap", async () => {
    const user = userEvent.setup();
    await renderLoaded();

    await user.click(screen.getByRole("button", { name: "Free", pressed: false }));
    expect(screen.getByText("2 rooms")).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Free for"), "120");
    expect(screen.getByText("1 room")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    await user.selectOptions(screen.getByLabelText("Building"), "11");
    expect(tableRooms()).toEqual(["AB2-301"]);
    await user.selectOptions(screen.getByLabelText("Building"), "10");
    await user.selectOptions(screen.getByLabelText("Floor"), "1");
    expect(tableRooms()).toEqual(["AB1-201", "AB1-202"]);
    await user.selectOptions(screen.getByLabelText("Room type"), "lab");
    expect(screen.getByText("0 rooms")).toBeInTheDocument();
  });

  test("finds a room by its number", async () => {
    const user = userEvent.setup();
    await renderLoaded();
    await user.type(screen.getByRole("searchbox", { name: "Room" }), "R-20");
    expect(tableRooms()).toEqual(["AB1-201", "AB1-202"]);
  });

  test("opens room details with the day's classes", async () => {
    const user = userEvent.setup();
    await renderLoaded();
    await user.click(within(screen.getByRole("table")).getByRole("button", { name: "AB1-101" }));
    const panel = await screen.findByRole("complementary", { name: "AB1-101" });
    expect(within(panel).getByText("Free until 12:00 · 1 h 30 min")).toBeInTheDocument();
    expect(await within(panel).findAllByText("CSE220")).not.toHaveLength(0);
    expect(within(panel).getByRole("link", { name: "Sign in" })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("complementary", { name: "AB1-101" })).not.toBeInTheDocument();
  });

  test("explains the WebGL fallback and hides map links", async () => {
    await renderLoaded("/list?fallback=webgl");
    expect(screen.getByText(/cannot show the 3D map/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "On map" })).not.toBeInTheDocument();
  });

  test("offers to show a room on the map otherwise", async () => {
    await renderLoaded();
    expect(screen.getAllByRole("button", { name: "On map" })).toHaveLength(5);
  });
});
