import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";

import type { CampusSite } from "../../api/types";
import { CAMPUS } from "../../test/fixtures";
import { PlacesPanel } from "./PlacesPanel";

const SITE: CampusSite = {
  model_url: "/models/edu/site.glb",
  title: "East Delta University",
  photo: null,
  note: null,
  attribution: null,
  view: null,
  tour: [],
  landmarks: [{ name: "Main gate", x: 13, y: 7, z: -34 }],
  places: [
    { name: "Library", category: "Study", building: "AB1", level: 1 },
    { name: "Nowhere", category: "Study", building: "GONE", level: 0 },
  ],
};

function setup() {
  const picked = { onBuilding: vi.fn(), onLandmark: vi.fn(), onPhotos: vi.fn(), onClose: vi.fn() };
  render(<PlacesPanel campus={CAMPUS} site={SITE} {...picked} />);
  return { user: userEvent.setup(), ...picked };
}

test("lists places by kind and goes to the right floor", async () => {
  const { user, onBuilding } = setup();
  const study = screen.getByRole("region", { name: "Study" });
  expect(within(study).getAllByRole("button")).toHaveLength(1); // a place in an unknown building is left out
  await user.click(within(study).getByRole("button", { name: /Library/ }));
  expect(onBuilding).toHaveBeenCalledWith(CAMPUS.buildings[0], 1);
});

test("a place with photos opens its photos", async () => {
  const spot = { area: "AB1", building: "AB1", level: 1, x: 0, y: 5, z: 0, look: [1, 0, 0] as [number, number, number], photos: ["/photos/1.jpg"] };
  const site = { ...SITE, tour: [{ ...spot, name: "Lobby" }, { ...spot, name: "Library" }] };
  const [onPhotos, onBuilding] = [vi.fn(), vi.fn()];
  render(<PlacesPanel campus={CAMPUS} site={site} onBuilding={onBuilding} onLandmark={vi.fn()} onPhotos={onPhotos} onClose={vi.fn()} />);
  await userEvent.click(within(screen.getByRole("region", { name: "Study" })).getByRole("button", { name: /Library/ }));
  expect(onPhotos).toHaveBeenCalledWith(1);
  expect(onBuilding).not.toHaveBeenCalled();
});

test("searches by name, and flies to outdoor places", async () => {
  const { user, onLandmark } = setup();
  await user.type(screen.getByLabelText("Search places"), "gate");
  expect(screen.queryByRole("region", { name: "Buildings" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Main gate" }));
  expect(onLandmark).toHaveBeenCalledWith(SITE.landmarks[0]);
  await user.type(screen.getByLabelText("Search places"), "xyz");
  expect(screen.getByText(/No place matches/)).toBeInTheDocument();
});
