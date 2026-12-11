import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";

import { flattenCampus, statusMap } from "../../lib/rooms";
import { CAMPUS, STATUSES, status } from "../../test/fixtures";
import { renderWithProviders } from "../../test/renderWithProviders";
import { FreeNowStrip } from "./FreeNowStrip";

const ENTRIES = flattenCampus(CAMPUS);
const VIEW = { date: "2026-12-06", time: "10:30", weekday: 6, isNow: true };

describe("FreeNowStrip", () => {
  test("puts free rooms first and never calls a probable one free", async () => {
    const onSelect = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(<FreeNowStrip entries={ENTRIES} statuses={statusMap(STATUSES)} view={VIEW} onSelect={onSelect} />);
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual([
      "AB1-201Free until 16:00",
      "AB1-101Free until 12:00",
      "AB1-202Probably free",
    ]);
    await user.click(screen.getByRole("button", { name: /AB1-201/ }));
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ room: expect.objectContaining({ id: 3 }) }));
  });

  test("is not there when nothing is free or nothing has loaded", () => {
    const { container, unmount } = renderWithProviders(
      <FreeNowStrip entries={ENTRIES} statuses={statusMap([status(1, "occupied", "12:00")])} view={VIEW} onSelect={vi.fn()} />,
    );
    expect(container).toBeEmptyDOMElement();
    unmount();
    const empty = renderWithProviders(<FreeNowStrip entries={ENTRIES} statuses={new Map()} view={VIEW} onSelect={vi.fn()} />);
    expect(empty.container).toBeEmptyDOMElement();
  });
});
