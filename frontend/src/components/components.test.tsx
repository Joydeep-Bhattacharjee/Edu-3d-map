import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useNavigationType } from "react-router";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { useSession } from "../auth/session";
import { flattenCampus, statusMap } from "../lib/rooms";
import { useMapStore } from "../store/mapStore";
import { AVAILABILITY, CAMPUS, STATUSES } from "../test/fixtures";
import { renderWithProviders, stubApi } from "../test/renderWithProviders";
import { AvailabilityBar } from "./AvailabilityBar";
import { ConfirmButton } from "./ConfirmButton";
import { ErrorBoundary } from "./ErrorBoundary";
import { Legend } from "./Legend";
import { RoomSearch } from "./RoomSearch";
import { StatusBadge } from "./StatusBadge";
import { TimePicker } from "./TimePicker";
import { TopBar } from "./TopBar";

beforeEach(() => {
  useMapStore.setState(useMapStore.getInitialState(), true);
});

afterEach(() => {
  vi.unstubAllGlobals();
  useSession.getState().setToken(null);
});

describe("StatusBadge", () => {
  test("shows the label with an icon and optional suffix", () => {
    render(<StatusBadge state="probably_free" suffix="2 h" />);
    expect(screen.getByText("Probably free")).toBeInTheDocument();
    expect(screen.getByText("2 h")).toBeInTheDocument();
  });

  test.each(["free", "occupied", "closed", "unknown"] as const)("renders %s with a decorative icon", (state) => {
    const { container } = render(<StatusBadge state={state} size="lg" />);
    expect(container.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });
});

describe("Legend", () => {
  test("opens to explain every status and the free disclaimer", async () => {
    const user = userEvent.setup();
    render(<Legend />);
    await user.click(screen.getByRole("button", { name: /key/i }));
    expect(screen.getByText("Probably free")).toBeInTheDocument();
    expect(screen.getByText(/never promises the room is empty/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /hide key/i }));
    expect(screen.queryByText(/never promises/)).not.toBeInTheDocument();
  });
});

describe("RoomSearch", () => {
  const entries = flattenCampus(CAMPUS);
  const statuses = statusMap(STATUSES);

  test("finds a room by code and selects it with the keyboard", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(<RoomSearch entries={entries} statuses={statuses} onSelect={onSelect} />);
    const box = screen.getByRole("combobox", { name: "Find a room" });
    await user.type(box, "20");
    expect(screen.getAllByRole("option")).toHaveLength(2);
    await user.keyboard("{ArrowDown}{ArrowUp}{ArrowDown}{Enter}");
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ room: expect.objectContaining({ code: "202" }) }));
    expect(box).toHaveValue("");
  });

  test("selects with the pointer and clears with Escape", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(<RoomSearch entries={entries} statuses={statuses} onSelect={onSelect} />);
    const box = screen.getByRole("combobox");
    await user.type(box, "Room 301");
    await user.pointer({ keys: "[MouseLeft>]", target: screen.getByRole("option", { name: /AB2-301/ }) });
    expect(onSelect).toHaveBeenCalledTimes(1);
    await user.type(box, "10");
    await user.keyboard("{Escape}");
    expect(box).toHaveValue("");
  });
});

describe("RoomSearch without a match", () => {
  test("says so instead of staying silent", async () => {
    const user = userEvent.setup();
    render(<RoomSearch entries={flattenCampus(CAMPUS)} statuses={statusMap(STATUSES)} onSelect={vi.fn()} />);
    await user.type(screen.getByRole("combobox"), "999");
    expect(screen.getByRole("status")).toHaveTextContent('No room matches "999" on this campus.');
    await user.clear(screen.getByRole("combobox"));
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });
});

describe("ConfirmButton", () => {
  test("acts only on the second press, and can be called off", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(<ConfirmButton label="Archive" question="Really?" confirmLabel="Archive it" onConfirm={onConfirm} />);
    await user.click(screen.getByRole("button", { name: "Archive" }));
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Archive" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Archive" }));
    await user.click(screen.getByRole("button", { name: "Archive it" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  test("leaves the focus near by, because the action often removes the button", async () => {
    const user = userEvent.setup();
    render(
      <section tabIndex={-1} aria-label="Floor 1">
        <ConfirmButton label="Delete" question="Really?" confirmLabel="Delete it" onConfirm={vi.fn()} />
      </section>,
    );
    await user.click(screen.getByRole("button", { name: "Delete" }));
    await user.click(screen.getByRole("button", { name: "Delete it" }));
    expect(screen.getByRole("region", { name: "Floor 1" })).toHaveFocus();
  });
});

describe("TimePicker", () => {
  test("an empty day or time cannot be shown", async () => {
    const user = userEvent.setup();
    render(<TimePicker />);
    await user.click(screen.getByRole("button", { name: /change the time shown/i }));
    await user.clear(screen.getByLabelText("Day"));
    expect(screen.getByRole("button", { name: "Show this time" })).toBeDisabled();
  });

  test("picks a campus day and time, then returns to now", async () => {
    const user = userEvent.setup();
    render(<TimePicker />);
    await user.click(screen.getByRole("button", { name: /change the time shown/i }));
    expect(screen.getByRole("dialog", { name: "Choose day and time" })).toBeInTheDocument();
    const day = screen.getByLabelText("Day");
    const time = screen.getByLabelText("Time");
    await user.clear(day);
    await user.type(day, "2026-12-07");
    await user.clear(time);
    await user.type(time, "09:30");
    await user.click(screen.getByRole("button", { name: "Show this time" }));
    expect(useMapStore.getState().moment).toEqual({ date: "2026-12-07", time: "09:30" });
    expect(screen.getByRole("button", { name: /Mon 7 Dec/ })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /change the time shown/i }));
    await user.click(screen.getByRole("button", { name: "Now" }));
    expect(useMapStore.getState().moment).toBeNull();
  });

  test("closes on Escape", async () => {
    const user = userEvent.setup();
    render(<TimePicker />);
    await user.click(screen.getByRole("button", { name: /change the time shown/i }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("ErrorBoundary", () => {
  test("shows the fallback and reports the error", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const onError = vi.fn();
    function Broken(): never {
      throw new Error("boom");
    }
    render(
      <ErrorBoundary fallback={<p>fallback</p>} onError={onError}>
        <Broken />
      </ErrorBoundary>,
    );
    expect(screen.getByText("fallback")).toBeInTheDocument();
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: "boom" }), expect.anything());
    spy.mockRestore();
  });
});

describe("AvailabilityBar", () => {
  const IDLE = { calendar: "default", isFetching: false, problem: null, syncedAt: Date.parse(AVAILABILITY.at), retry: () => {} };
  const semester = { ...AVAILABILITY.semester, calendar: "default", weekend_days: [4, 5], opens_at: "08:00", closes_at: "18:00", holidays: [] };

  test("counts free and probably free rooms and switches semester", async () => {
    stubApi({ "/semesters": [semester] });
    const user = userEvent.setup();
    renderWithProviders(<AvailabilityBar availability={AVAILABILITY} {...IDLE} isFetching />);
    expect(screen.getByText("+1")).toBeInTheDocument();
    await screen.findByRole("option", { name: "Fall 2026 (active)" });
    const select = screen.getByLabelText("Semester");
    await user.selectOptions(select, "1");
    expect(useMapStore.getState().semesterId).toBe(1);
    await user.selectOptions(select, "");
    expect(useMapStore.getState().semesterId).toBeNull();
  });

  test("offers only the semesters of the campus's calendar", async () => {
    stubApi({ "/semesters": [semester, { ...semester, id: 2, name: "Trimester 3", calendar: "novus" }] });
    renderWithProviders(<AvailabilityBar availability={AVAILABILITY} {...IDLE} />);
    await screen.findByRole("option", { name: "Fall 2026 (active)" });
    expect(screen.queryByRole("option", { name: /Trimester 3/ })).not.toBeInTheDocument();
  });

  test("says that an archived semester only tells about the past", async () => {
    stubApi({ "/semesters": [{ ...semester, status: "archived" }] });
    useMapStore.getState().setSemester(1);
    renderWithProviders(<AvailabilityBar availability={{ ...AVAILABILITY, semester: null }} {...IDLE} />);
    expect(await screen.findByText("Fall 2026 is archived. Pick a past date to see its routine.")).toBeInTheDocument();
  });

  test("explains when no semester covers the date", () => {
    stubApi({ "/semesters": [] });
    renderWithProviders(<AvailabilityBar availability={{ ...AVAILABILITY, semester: null }} {...IDLE} />);
    expect(screen.getByText(/No active semester for this date/)).toBeInTheDocument();
  });

  test("shows a loading line before data arrives", () => {
    stubApi({ "/semesters": [] });
    renderWithProviders(<AvailabilityBar availability={undefined} {...IDLE} isFetching />);
    expect(screen.getByText("Loading rooms…")).toBeInTheDocument();
  });

  test("says so when room status cannot be loaded, and retries", async () => {
    stubApi({ "/semesters": [] });
    const user = userEvent.setup();
    const onRetry = vi.fn();
    renderWithProviders(<AvailabilityBar availability={undefined} {...IDLE} problem="failed" retry={onRetry} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Room status could not be loaded");
    expect(screen.queryByText("Loading rooms…")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalled();
  });

  test("warns when the shown status is out of date", () => {
    stubApi({ "/semesters": [] });
    renderWithProviders(<AvailabilityBar availability={AVAILABILITY} {...IDLE} problem="stale" />);
    expect(screen.getByRole("alert")).toHaveTextContent("Cannot reach the server. Last synced Sun 6 Dec, 10:30.");
  });
});

describe("TopBar", () => {
  test("the link of the page on screen adds no second history entry", async () => {
    stubApi({ "/campuses": [CAMPUS] });
    const user = userEvent.setup();
    function LastMove() {
      return <p data-testid="move">{useNavigationType()}</p>;
    }
    renderWithProviders(
      <>
        <TopBar />
        <LastMove />
      </>,
      { route: "/?campus=main&b=10" },
    );
    await user.click(screen.getByRole("link", { name: "Campus Twin home" }));
    expect(screen.getByTestId("move")).toHaveTextContent("REPLACE");
    await user.click(screen.getAllByRole("link", { name: "List" })[0] as HTMLElement);
    expect(screen.getByTestId("move")).toHaveTextContent("PUSH");
  });

  test("switches campus and offers sign in", async () => {
    stubApi({ "/campuses": [CAMPUS, { ...CAMPUS, id: 2, slug: "novus", name: "Novus Campus", buildings: [] }] });
    const user = userEvent.setup();
    renderWithProviders(<TopBar />);
    const novus = await screen.findByRole("button", { name: "Novus" });
    expect(screen.getByRole("button", { name: "Main" })).toHaveAttribute("aria-pressed", "true");
    await user.click(novus);
    expect(useMapStore.getState().campus).toBe("novus");
    expect(screen.getByRole("link", { name: "Sign in" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Admin" })).not.toBeInTheDocument();
  });

  test("shows the admin link and sign out to staff", async () => {
    useSession.getState().setToken("token");
    stubApi({ "/campuses": [CAMPUS], "/me": { id: 1, email: "mod@example.edu", role: "moderator" } });
    renderWithProviders(<TopBar />);
    await waitFor(() => expect(screen.getAllByRole("link", { name: "Admin" }).length).toBeGreaterThan(0));
    expect(screen.getByRole("button", { name: "Sign out" })).toBeInTheDocument();
  });
});
