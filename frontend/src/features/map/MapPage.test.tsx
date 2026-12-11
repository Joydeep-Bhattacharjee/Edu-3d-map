import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { App } from "../../App";
import { useMapStore } from "../../store/mapStore";
import { AVAILABILITY, CAMPUS, SEMESTER } from "../../test/fixtures";
import { renderWithProviders, stubApi } from "../../test/renderWithProviders";

/** jsdom cannot draw: this stands in for the 3D scene and offers what a tap on it does. */
vi.mock("./CampusScene", () => ({
  default: ({ campus, zoom, onSelectBuilding, onContextLost }: { campus: typeof CAMPUS; zoom: { id: number; direction: number }; onSelectBuilding: (b: unknown) => void; onContextLost: () => void }) => (
    <div>
      <button onClick={() => onSelectBuilding(campus.buildings[0])}>tap AB1</button>
      <button onClick={onContextLost}>lose WebGL</button>
      <output aria-label="zoom">{`${zoom.id}:${zoom.direction}`}</output>
    </div>
  ),
}));

const SCHEDULE = { room_id: 3, on_date: "2026-12-06", semester: null, closed_reason: null, opens_at: "08:00", closes_at: "18:00", blocks: [] };

beforeEach(() => {
  useMapStore.setState(useMapStore.getInitialState(), true);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ getExtension: () => null } as never);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("map page", () => {
  test("goes from the campus to a floor to a room and back", async () => {
    stubApi({ "/campuses": [CAMPUS], "/availability": AVAILABILITY, "/semesters": [SEMESTER], "/rooms/3/schedule": SCHEDULE });
    useMapStore.getState().setMoment({ date: "2026-12-06", time: "10:30" });
    const user = userEvent.setup();
    renderWithProviders(<App />);
    expect(await screen.findByRole("heading", { name: "Main Campus map" })).toBeInTheDocument();

    expect(screen.queryByText(/simple grid/)).not.toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "tap AB1" }));
    expect(screen.getByText(/Rooms are drawn in a simple grid/)).toBeInTheDocument(); // no floor plan yet
    const floors = screen.getByRole("group", { name: "Floors of Academic Building 1" });
    expect(within(floors).getAllByRole("button")[0]).toHaveAccessibleName("Floor 1, 1 free, 1 probably free");
    await user.click(within(floors).getByRole("button", { name: /Floor 1/ }));
    expect(useMapStore.getState().floorId).toBe(101);

    await user.click(screen.getByRole("button", { name: "Reset view" }));
    expect(screen.queryByRole("group", { name: /Floors of/ })).not.toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: /AB1-201/ })); // from the free rooms
    const panel = screen.getByRole("complementary");
    expect(within(panel).getByRole("heading", { name: /AB1-201/ })).toBeInTheDocument();
    await user.click(within(panel).getByRole("button", { name: "Close room details" }));
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
  });

  test("buttons zoom in and out", async () => {
    stubApi({ "/campuses": [CAMPUS], "/availability": AVAILABILITY, "/semesters": [SEMESTER] });
    const user = userEvent.setup();
    renderWithProviders(<App />);
    await user.click(await screen.findByRole("button", { name: "Zoom in" }));
    await user.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(screen.getByLabelText("zoom")).toHaveTextContent("2:1");
    await user.click(screen.getByRole("button", { name: "Zoom out" }));
    expect(screen.getByLabelText("zoom")).toHaveTextContent("3:-1");
    expect(screen.queryByRole("button", { name: "Full screen" })).not.toBeInTheDocument(); // jsdom cannot, like an iPhone
  });

  test("a lost 3D context opens the list", async () => {
    stubApi({ "/campuses": [CAMPUS], "/availability": AVAILABILITY, "/semesters": [SEMESTER] });
    const user = userEvent.setup();
    renderWithProviders(<App />);
    await user.click(await screen.findByRole("button", { name: "lose WebGL" }));
    expect(await screen.findByText(/cannot show the 3D map/)).toBeInTheDocument();
  });

  test("offers the list when the campus does not load", async () => {
    stubApi({});
    renderWithProviders(<App />);
    await waitFor(() => expect(screen.getByRole("link", { name: "Open the list view" })).toHaveAttribute("href", "/list"));
  });
});
