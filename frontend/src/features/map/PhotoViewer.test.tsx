import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";

import type { TourStop } from "../../api/types";
import { PhotoViewer } from "./PhotoViewer";
import { moveAlong, thumbnail } from "./photoTour";

const stop = (name: string, photos: string[]): TourStop => ({ name, area: "Outside", building: null, level: 0, x: 0, y: 2, z: 0, look: [1, 0, 0], photos });
const STOPS = [stop("Gate", ["/photos/edu/1.jpg", "/photos/edu/2.jpg"]), stop("Lawn", ["/photos/edu/3.jpg"])];

test("the photos of one place go round, and never run into the next place", () => {
  expect(moveAlong(STOPS, { stop: 0, photo: 0 }, 1)).toEqual({ stop: 0, photo: 1 });
  expect(moveAlong(STOPS, { stop: 0, photo: 1 }, 1)).toEqual({ stop: 0, photo: 0 });
  expect(moveAlong(STOPS, { stop: 0, photo: 0 }, -1)).toEqual({ stop: 0, photo: 1 });
  expect(moveAlong(STOPS, { stop: 1, photo: 0 }, 1)).toEqual({ stop: 1, photo: 0 });
  expect(thumbnail("/photos/edu/3.jpg")).toBe("/photos/edu/thumb/3.jpg");
});

test("says what is in a photo that has a caption, and only there", () => {
  const stops = [{ ...stop("Lobby", ["/photos/edu/1.jpg", "/photos/edu/2.jpg"]), captions: { "/photos/edu/2.jpg": "Left of the fan: EEE faculty room" } }];
  const view = (photo: number) => <PhotoViewer stops={stops} at={{ stop: 0, photo }} onMove={vi.fn()} onWalk={vi.fn()} onClose={vi.fn()} />;
  const { rerender } = render(view(1));
  expect(screen.getByText("Left of the fan: EEE faculty room")).toBeInTheDocument();
  rerender(view(0));
  expect(screen.queryByText(/EEE faculty room/)).not.toBeInTheDocument();
});

test("a place with one photo has nothing to move to", () => {
  render(<PhotoViewer stops={STOPS} at={{ stop: 1, photo: 0 }} onMove={vi.fn()} onWalk={vi.fn()} onClose={vi.fn()} />);
  expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Walk here in 3D", "Back to map"]);
});

test("shows the photo, and moves by button and by key", async () => {
  const user = userEvent.setup();
  const [onMove, onWalk, onClose] = [vi.fn(), vi.fn(), vi.fn()];
  render(<PhotoViewer stops={STOPS} at={{ stop: 0, photo: 1 }} onMove={onMove} onWalk={onWalk} onClose={onClose} />);
  expect(screen.getByRole("img", { name: "Gate, Outside" })).toHaveAttribute("src", "/photos/edu/2.jpg");
  expect(screen.getByText(/photo 2 of 2/)).toBeInTheDocument();
  expect(screen.queryByText("Lawn")).not.toBeInTheDocument(); // another place
  await user.click(screen.getByRole("button", { name: "Next photo" }));
  await user.keyboard("{ArrowLeft}");
  await user.click(screen.getByRole("button", { name: "Photo 2 of 2" }));
  expect(onMove.mock.calls).toEqual([[{ stop: 0, photo: 0 }], [{ stop: 0, photo: 0 }], [{ stop: 0, photo: 1 }]]);
  await user.click(screen.getByRole("button", { name: "Walk here in 3D" }));
  expect(onWalk).toHaveBeenCalledWith(STOPS[0]);
  await user.keyboard("{Escape}");
  expect(onClose).toHaveBeenCalled();
});

test("opened during a walk, it goes back to the walk", () => {
  render(<PhotoViewer stops={STOPS} at={{ stop: 1, photo: 0 }} from="walk" onMove={vi.fn()} onWalk={vi.fn()} onClose={vi.fn()} />);
  expect(screen.getByRole("button", { name: "Back to walk" })).toBeInTheDocument();
});

test("a campus that cannot be walked does not offer it", () => {
  render(<PhotoViewer stops={STOPS} at={{ stop: 1, photo: 0 }} onMove={vi.fn()} onClose={vi.fn()} />);
  expect(screen.queryByRole("button", { name: "Walk here in 3D" })).not.toBeInTheDocument();
});
