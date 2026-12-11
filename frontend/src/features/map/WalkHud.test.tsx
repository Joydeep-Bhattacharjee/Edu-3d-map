import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";

import type { TourStop } from "../../api/types";
import { WalkHud } from "./WalkHud";

const stop = (name: string, area: string): TourStop => ({ name, area, building: null, level: 0, x: 0, y: 2, z: 0, look: [1, 0, 0], photos: ["/photos/edu/1.jpg"] });
const ENTRANCE = stop("Entrance", "Outside");
const LOBBY = stop("Lobby", "Ground floor");
const LIBRARY = stop("Library", "First floor");
const TOUR = [ENTRANCE, LOBBY, LIBRARY];

function setup(extra: Partial<Parameters<typeof WalkHud>[0]> = {}) {
  const asked = { onHold: vi.fn(), onGo: vi.fn(), onPhotos: vi.fn(), onExit: vi.fn() };
  render(<WalkHud tour={TOUR} place={ENTRANCE} message={null} isPaused={false} {...asked} {...extra} />);
  return { user: userEvent.setup(), ...asked };
}

test("a button walks for as long as it is held", () => {
  const { onHold } = setup();
  const forward = screen.getByRole("button", { name: "Walk forward" });
  fireEvent.pointerDown(forward);
  expect(onHold).toHaveBeenLastCalledWith({ forward: 1 });
  fireEvent.pointerUp(forward);
  expect(onHold).toHaveBeenLastCalledWith({ forward: 0 });
});

test("a held button works from the keyboard too", () => {
  const { onHold } = setup();
  const left = screen.getByRole("button", { name: "Turn left" });
  fireEvent.keyDown(left, { key: " " });
  expect(onHold).toHaveBeenLastCalledWith({ turn: 1 });
  fireEvent.keyUp(left, { key: " " });
  expect(onHold).toHaveBeenLastCalledWith({ turn: 0 });
});

test("a touch that the phone takes away stops the walk", () => {
  const { onHold } = setup();
  const back = screen.getByRole("button", { name: "Walk back" });
  fireEvent.pointerDown(back);
  fireEvent.pointerCancel(back);
  expect(onHold).toHaveBeenLastCalledWith({ forward: 0 });
});

test("lists the places to walk to by area, without the one you are at", async () => {
  const { user, onGo } = setup();
  expect(screen.getByText("Near: Entrance")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Walk to…" }));
  expect(screen.queryByRole("button", { name: "Entrance" })).not.toBeInTheDocument();
  const upstairs = screen.getByRole("region", { name: "First floor" });

  await user.click(within(upstairs).getByRole("button", { name: "Library" }));

  expect(onGo).toHaveBeenCalledWith(LIBRARY);
  expect(screen.queryByRole("region", { name: "First floor" })).not.toBeInTheDocument(); // the list closes
  expect(screen.getByRole("group", { name: "Walking" })).toHaveFocus(); // so the walking keys work
});

test("says how to walk with a mouse or a finger", () => {
  setup();
  expect(screen.getByText(/Click the floor to walk there/)).toBeInTheDocument();
  expect(screen.getByText(/Tap the floor to walk there/)).toBeInTheDocument(); // one of the two is hidden by the kind of pointer
});

test("between places there are no photos to see", () => {
  setup({ place: null });
  expect(screen.getByText("On campus")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "See the photos" })).not.toBeInTheDocument();
});

test("news comes before the place", () => {
  setup({ message: "Walking to Library" });
  expect(screen.getByText("Walking to Library")).toBeInTheDocument();
  expect(screen.queryByText("Near: Entrance")).not.toBeInTheDocument();
});

test("Escape goes back to the map, but not while a photo is open", async () => {
  const { user, onExit } = setup({ isPaused: true });
  await user.keyboard("{Escape}");
  expect(onExit).not.toHaveBeenCalled();
});

test("Escape and the button go back to the map", async () => {
  const { user, onExit, onPhotos } = setup();
  await user.click(screen.getByRole("button", { name: "See the photos" }));
  expect(onPhotos).toHaveBeenCalledWith(ENTRANCE);
  await user.keyboard("{Escape}");
  await user.click(screen.getByRole("button", { name: "Back to map" }));
  expect(onExit).toHaveBeenCalledTimes(2);
});

test("Escape closes an open list before it ends the walk", async () => {
  const { user, onExit } = setup();
  await user.click(screen.getByRole("button", { name: "Walk to…" }));
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("button", { name: "Library" })).not.toBeInTheDocument();
  expect(onExit).not.toHaveBeenCalled();
  await user.keyboard("{Escape}");
  expect(onExit).toHaveBeenCalledOnce();
});

test("a screen reader's plain click takes a few steps", () => {
  vi.useFakeTimers();
  try {
    const { onHold } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Walk forward" }));
    expect(onHold.mock.calls).toEqual([[{ forward: 1 }]]);
    vi.runAllTimers();
    expect(onHold).toHaveBeenLastCalledWith({ forward: 0 });
  } finally {
    vi.useRealTimers();
  }
});

test("the click at the end of a key press or a touch adds no steps", async () => {
  const { user, onHold } = setup();
  const forward = screen.getByRole("button", { name: "Walk forward" });
  await user.click(forward);
  forward.focus();
  await user.keyboard(" ");
  await user.keyboard("{Enter}");
  const presses = onHold.mock.calls.filter(([part]) => part.forward === 1);
  expect(presses).toHaveLength(3); // the touch, the space bar and Enter: one each
});
