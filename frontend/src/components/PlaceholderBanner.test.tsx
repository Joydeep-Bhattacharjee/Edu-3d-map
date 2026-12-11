import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { App } from "../App";
import { useMapStore } from "../store/mapStore";
import { AVAILABILITY, CAMPUS, SEMESTER } from "../test/fixtures";
import { renderWithProviders, stubApi } from "../test/renderWithProviders";

const REAL = { ...CAMPUS, id: 2, slug: "real", name: "Real Campus" };
const MADE_UP = { ...CAMPUS, buildings: CAMPUS.buildings.map((b) => ({ ...b, is_placeholder: true })) };

beforeEach(() => {
  useMapStore.setState(useMapStore.getInitialState(), true);
  stubApi({ "/campuses": [MADE_UP, REAL], "/availability": AVAILABILITY, "/semesters": [SEMESTER], "/sections": { semester: null, sections: [] } });
});
afterEach(() => vi.unstubAllGlobals());

describe("placeholder banner", () => {
  test.each(["/list", "/routine", "/sign-in"])("labels made-up data on %s", async (route) => {
    renderWithProviders(<App />, { route });
    expect(await screen.findByRole("note", { name: "Placeholder data" })).toHaveTextContent("Buildings, rooms and classes here are made up.");
  });

  test("is gone on a real campus", async () => {
    renderWithProviders(<App />, { route: "/list" });
    await userEvent.setup().click(await screen.findByRole("button", { name: "Real" }));
    expect(screen.queryByRole("note", { name: "Placeholder data" })).not.toBeInTheDocument();
  });
});
