/** Walking and turning, seen from the page. The 3D scene itself is drawn only in a real browser. */
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import type { Campus, TourStop } from "../../api/types";
import { App } from "../../App";
import { useMapStore } from "../../store/mapStore";
import { AVAILABILITY, CAMPUS, SEMESTER } from "../../test/fixtures";
import { renderWithProviders, stubApi } from "../../test/renderWithProviders";
import type { TurnRequest } from "./CameraRig";
import type { WalkScene } from "./WalkRig";

type SceneProps = { turn: TurnRequest; walk: WalkScene | null };

vi.mock("./CampusScene", () => ({
  default: ({ turn, walk }: SceneProps) => (
    <div>
      <output aria-label="turn">{`${turn.id}:${turn.direction}`}</output>
      <output aria-label="walk">{walk ? `${walk.order.stop.name}, ${walk.order.isJump ? "at once" : "on foot"}, forward ${walk.held.forward}${walk.isPaused ? ", paused" : ""}` : "no"}</output>
      <button onClick={() => walk?.onPlace(0)}>come to the first place</button>
      <button onClick={() => walk?.onProgress("going")}>set off</button>
      <button onClick={() => walk?.onProgress("moved")}>be moved</button>
      <button onClick={() => walk?.onProgress("nowhere")}>be stuck</button>
      <button onClick={() => walk?.onProgress("blocked")}>tap a wall</button>
    </div>
  ),
}));

const stop = (name: string): TourStop => ({ name, area: "Inside", building: null, level: 0, x: 0, y: 2, z: 0, look: [1, 0, 0], photos: ["/photos/edu/1.jpg"] });
const PLAN = { cell: 1, west: 0, north: 0, columns: 2, rows: 1, lowest: 0, rise: 0.25, layers: [btoa(String.fromCharCode(1, 1))] };
const WALK_URL = "/models/edu/walk.json";

function campusWith(walk: { url: string; start: string } | null): Campus {
  return {
    ...CAMPUS,
    site: { model_url: "/models/edu/site.glb", title: null, photo: null, note: null, attribution: null, view: null, landmarks: [], places: [], tour: [stop("Lobby"), stop("Entrance")], walk },
  };
}

function open(campus: Campus, routes: Record<string, unknown> = { [WALK_URL]: PLAN }) {
  stubApi({ "/campuses": [campus], "/availability": AVAILABILITY, "/semesters": [SEMESTER], ...routes });
  renderWithProviders(<App />);
  return userEvent.setup();
}

const walk = () => screen.getByLabelText("walk");

beforeEach(() => {
  useMapStore.setState(useMapStore.getInitialState(), true);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ getExtension: () => null } as never);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test("a walk starts at the entrance and goes to other places on foot", async () => {
  const user = open(campusWith({ url: WALK_URL, start: "Entrance" }));
  await user.click(await screen.findByRole("button", { name: "Walk inside" }));
  expect(await screen.findByText("Entrance, at once, forward 0")).toBe(walk());
  expect(screen.queryByRole("button", { name: "Zoom in" })).not.toBeInTheDocument(); // the map's own buttons make way

  await user.click(screen.getByRole("button", { name: "Walk to…" }));
  await user.click(screen.getByRole("button", { name: "Lobby" }));
  expect(walk()).toHaveTextContent("Lobby, on foot, forward 0");
  await user.click(screen.getByRole("button", { name: "set off" }));
  expect(screen.getByText("Walking to Lobby")).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Back to map" }));
  expect(walk()).toHaveTextContent("no");
  expect(screen.getByRole("button", { name: "Zoom in" })).toBeInTheDocument();
});

test("photos open in the middle of a walk, and the walk goes on after", async () => {
  const user = open(campusWith({ url: WALK_URL, start: "Entrance" }));
  await user.click(await screen.findByRole("button", { name: "Walk inside" }));
  await screen.findByText("Entrance, at once, forward 0");
  await user.click(screen.getByRole("button", { name: "come to the first place" }));
  expect(screen.getByText("Near: Lobby")).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "See the photos" }));
  expect(screen.getByRole("dialog", { name: "Photos of Lobby" })).toBeInTheDocument();
  expect(walk()).toHaveTextContent("paused");
  await user.keyboard("{Escape}"); // closes the photos, and only them

  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(walk()).toHaveTextContent("Entrance, at once, forward 0");
});

test("says so when there is no way on foot, or no such place", async () => {
  const user = open(campusWith({ url: WALK_URL, start: "Entrance" }));
  await user.click(await screen.findByRole("button", { name: "Walk inside" }));
  await screen.findByText("Entrance, at once, forward 0");
  await user.click(screen.getByRole("button", { name: "be moved" }));
  expect(screen.getByText("Entrance cannot be reached on foot yet, so you were moved there.")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "be stuck" }));
  expect(screen.getByText("Entrance cannot be visited in 3D yet.")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "tap a wall" }));
  expect(screen.getByText("You cannot walk there. Pick a spot on the floor.")).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Back to map" }));
  await user.click(screen.getByRole("button", { name: "Walk inside" }));
  expect(screen.queryByText("Entrance cannot be visited in 3D yet.")).not.toBeInTheDocument(); // old news
});

test("says so when the floor plan does not load", async () => {
  const user = open(campusWith({ url: WALK_URL, start: "Entrance" }), {});
  await user.click(await screen.findByRole("button", { name: "Walk inside" }));
  expect(await screen.findByText("Walking could not start. Check your connection.")).toBeInTheDocument();
});

test("a campus without a floor plan cannot be walked", async () => {
  open(campusWith(null));
  expect(await screen.findByRole("button", { name: "Zoom in" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Walk inside" })).not.toBeInTheDocument();
});

test("buttons turn the map either way, and north up again", async () => {
  const user = open(campusWith(null));
  await user.click(await screen.findByRole("button", { name: "Turn right" }));
  expect(screen.getByLabelText("turn")).toHaveTextContent("1:1");
  await user.click(screen.getByRole("button", { name: "Turn left" }));
  expect(screen.getByLabelText("turn")).toHaveTextContent("2:-1");
  await user.click(screen.getByRole("button", { name: "North up" }));
  expect(screen.getByLabelText("turn")).toHaveTextContent("3:0");
});
