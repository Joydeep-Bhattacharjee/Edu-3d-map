import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import type { CoverageReport, Upload } from "../../api/types";
import { useSession } from "../../auth/session";
import { CAMPUS, SEMESTER, session } from "../../test/fixtures";
import { refusal, renderWithProviders, sent, stubApi } from "../../test/renderWithProviders";
import { AuditTab, UsersTab } from "./AdminTabs";
import { CampusTab } from "./CampusTab";
import { DataTab } from "./DataTab";
import { ConflictsTab, QueueTab } from "./ModerationTabs";
import { OverridesTab } from "./OverridesTab";
import { RoomsTab } from "./RoomsTab";
import { SemestersTab } from "./SemestersTab";

beforeEach(() => useSession.setState({ token: "token" }));
afterEach(() => {
  useSession.setState({ token: null });
  vi.unstubAllGlobals();
});

const SECTION = { id: 5, department: "CSE", batch: "55", label: "A", is_expected: true };
const UPLOAD: Upload = {
  id: 3,
  status: "submitted",
  semester_id: 1,
  section: SECTION,
  error: null,
  created_at: "2026-12-06T04:00:00Z",
  reviewed_at: null,
  review_note: null,
  has_file: false,
  uploader_email: "s@example.edu",
  copied_from: [],
  change: null,
  rows: [],
};

describe("campuses tab", () => {
  test("marks made-up buildings and says how to replace them", async () => {
    const [first, second] = CAMPUS.buildings;
    if (!first || !second) throw new Error("fixture");
    stubApi({ "/campuses": [{ ...CAMPUS, buildings: [{ ...first, is_placeholder: true }, second] }] });
    renderWithProviders(<CampusTab />);

    const rows = within(await screen.findByRole("region", { name: "Main Campus" })).getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent(/Placeholder.*start from an empty database.*README/);
    expect(rows[1]).not.toHaveTextContent("Placeholder");
  });
});

describe("approving a routine", () => {
  async function openReview(change: Upload["change"]) {
    const fetchMock = stubApi({
      "/campuses": [CAMPUS],
      "/uploads": [{ ...UPLOAD, row_count: 1, issue_count: 0 }],
      "/uploads/3": { ...UPLOAD, change },
      "/uploads/3/review": { status: "approved", counts: {} },
    });
    const user = userEvent.setup();
    renderWithProviders(<QueueTab />);
    await user.click(await screen.findByRole("button", { name: /CSE · 55 · A/ }));
    return { user, fetchMock, approve: await screen.findByRole("button", { name: "Approve and publish" }) };
  }

  test("losing half the routine needs a second look", async () => {
    const removed = [session(1, "CSE101"), session(2, "CSE102", { weekday: 0 })];
    const { user, fetchMock, approve } = await openReview({ current: 4, removed, open_conflicts: 1 });
    const note = screen.getByRole("note");
    expect(note).toHaveTextContent("Approving removes 2 of this section's 4 published classes.");
    await waitFor(() => expect(note).toHaveTextContent("CSE102 Mon 08:30–10:00 AB1-101"));
    expect(note).toHaveTextContent("closes 1 open conflict from");
    expect(approve).toBeDisabled();
    await user.click(screen.getByRole("checkbox", { name: /really ended/ }));
    await user.click(approve);
    expect(sent(fetchMock, "POST")).toEqual({ path: "/uploads/3/review", body: { action: "approve", note: null, removes: 2 } });
  });

  test("a tick counts for the list that was shown, not for a longer one", async () => {
    const change = { current: 4, removed: [session(1, "CSE101"), session(2, "CSE102")], open_conflicts: 0 };
    const routes: Record<string, unknown> = {
      "/campuses": [CAMPUS],
      "/uploads": [{ ...UPLOAD, row_count: 1, issue_count: 0 }],
      "/uploads/3": { ...UPLOAD, change },
      "/uploads/3/review": refusal(409, "removes_classes", "Approving removes 3 of 4 published classes of this section."),
    };
    stubApi(routes);
    const user = userEvent.setup();
    renderWithProviders(<QueueTab />);
    await user.click(await screen.findByRole("button", { name: /CSE · 55 · A/ }));
    await user.click(await screen.findByRole("checkbox", { name: /really ended/ }));
    routes["/uploads/3"] = { ...UPLOAD, change: { ...change, removed: [...change.removed, session(3, "CSE103")] } };
    await user.click(screen.getByRole("button", { name: "Approve and publish" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("removes 3 of 4");
    await waitFor(() => expect(screen.getByRole("checkbox", { name: /really ended/ })).not.toBeChecked());
    expect(screen.getByText(/CSE103/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Approve and publish" })).toBeDisabled();
  });

  test("a small change is shown without a checkbox", async () => {
    const { approve } = await openReview({ current: 8, removed: [session(1, "CSE101")], open_conflicts: 0 });
    expect(screen.getByRole("note")).toHaveTextContent("removes 1 of");
    expect(approve).toBeEnabled();
  });

  test("a first routine has nothing to compare with", async () => {
    const { approve } = await openReview({ current: 0, removed: [], open_conflicts: 0 });
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
    expect(approve).toBeEnabled();
  });
});

describe("conflicts", () => {
  const fields = { weekday: 6, start: "09:30", end: "11:00", course_code: "CSE999", section: null, room_text: "101", room_id: 1, teacher: null, room_candidates: [] };
  const conflict = { upload_id: 3, section: SECTION, row: { id: 9, row_index: 0, raw_text: "", fields, session_id: 1, issue: "conflict" } };

  test("lists every class in the way and what choosing costs", async () => {
    stubApi({ "/campuses": [CAMPUS], "/moderation/conflicts": [{ ...conflict, existing: [session(1, "CSE101"), session(2, "CSE103")] }] });
    renderWithProviders(<ConflictsTab />);
    expect(await screen.findByText("CSE101")).toBeInTheDocument();
    expect(screen.getByText("CSE103")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Use new upload, remove 2 classes" })).toBeEnabled();
  });

  test("an official class cannot be replaced from here", async () => {
    stubApi({ "/campuses": [CAMPUS], "/moderation/conflicts": [{ ...conflict, existing: [session(1, "CSE101", { source: "master" })] }] });
    renderWithProviders(<ConflictsTab />);
    expect(await screen.findByRole("button", { name: "Use new upload" })).toBeDisabled();
    expect(screen.getByText(/official routine wins/)).toBeInTheDocument();
  });
});

describe("coverage", () => {
  const building = { building_id: 1, campus: "Main", departments: ["CSE"], published: 2, expected: 2, ratio: 1, confident: true, has_classes: true, missing_departments: [] };
  const section = { department: "CSE", batch: "55", published: true, classes: 10, thin: false };
  const REPORT: CoverageReport = {
    semester_id: 1,
    has_master_routine: true, // of one department: it must not make every building "Free"
    threshold: 0.9,
    min_section_classes: 3,
    buildings: [
      { ...building, building: "Done" },
      { ...building, building_id: 2, building: "Short", confident: false, published: 1, ratio: 0.5 },
      { ...building, building_id: 3, building: "Unlisted", confident: false, ratio: null, missing_departments: ["EEE"] },
      { ...building, building_id: 4, building: "Empty", confident: false, has_classes: false },
    ],
    sections: [
      { ...section, id: 1, label: "A" },
      { ...section, id: 2, label: "B", published: false, classes: 2, thin: true },
      { ...section, id: 3, label: "C", published: false, classes: 0 },
    ],
  };

  test("says the same as the map, and what is missing", async () => {
    stubApi({ "/semesters": [SEMESTER], "/admin/coverage": REPORT });
    renderWithProviders(<DataTab />);
    const row = async (name: string) => (await screen.findByRole("rowheader", { name: `Main/${name}` })).closest("tr") as HTMLElement;
    expect(within(await row("Done")).getByText("Free")).toBeInTheDocument();
    expect(await row("Short")).toHaveTextContent("Probably free1 routines missing or too short");
    expect(await row("Unlisted")).toHaveTextContent("Probably freeNo section list for EEE");
    expect(await row("Empty")).toHaveTextContent("UnknownNo class published here yet");
    expect(screen.getByText("1 sections without a published routine")).toBeInTheDocument();
    expect(screen.getByText(/^1 routines too short to count/)).toBeInTheDocument();
    expect(screen.getByText("CSE 55 B (2)")).toBeInTheDocument();
  });
});

describe("semesters", () => {
  const DRAFT = { ...SEMESTER, id: 2, name: "Fall 2026 v2", status: "draft", holidays: [] };

  test("asks before archiving the running semester", async () => {
    const fetchMock = stubApi({ "/campuses": [CAMPUS], "/semesters": [SEMESTER], "/admin/semesters/1": SEMESTER });
    const user = userEvent.setup();
    renderWithProviders(<SemestersTab />);
    await user.click(await screen.findByRole("button", { name: "Archive" }));
    expect(screen.getByText(/Every room shows Unknown/)).toBeInTheDocument();
    expect(sent(fetchMock, "PATCH")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Archive it" }));
    expect(sent(fetchMock, "PATCH")).toEqual({ path: "/admin/semesters/1", body: { status: "archived" } });
  });

  test("warns when activating replaces another semester", async () => {
    stubApi({ "/campuses": [CAMPUS], "/semesters": [SEMESTER, DRAFT] });
    const user = userEvent.setup();
    renderWithProviders(<SemestersTab />);
    await user.click(await screen.findByRole("button", { name: "Make active" }));
    expect(screen.getByText(/This archives Fall 2026, whose dates overlap/)).toBeInTheDocument();
  });

  test("a refused second semester keeps what was typed", async () => {
    const routes: Record<string, unknown> = { "/campuses": [CAMPUS], "/semesters": [], "/admin/semesters": DRAFT };
    stubApi(routes);
    const user = userEvent.setup();
    renderWithProviders(<SemestersTab />);
    const fill = async (name: string) => {
      await user.type(screen.getByLabelText("Name"), name);
      await user.type(screen.getByLabelText("Starts"), "2027-01-15");
      await user.type(screen.getByLabelText("Ends"), "2027-05-15");
      await user.click(screen.getByRole("button", { name: "Create semester" }));
    };
    await fill("Spring 2027");
    await waitFor(() => expect(screen.getByLabelText("Name")).toHaveValue(""));
    routes["/admin/semesters"] = refusal(409, "duplicate", "This semester already exists.");
    await fill("Summer 2027");
    expect(await screen.findByText("This semester already exists.")).toBeInTheDocument();
    expect(screen.getByLabelText("Name")).toHaveValue("Summer 2027");
  });

  test("corrects dates and removes a holiday", async () => {
    const fetchMock = stubApi({ "/campuses": [CAMPUS], "/semesters": [SEMESTER], "/admin/semesters/1": SEMESTER, "/admin/semesters/1/holidays/7": {} });
    const user = userEvent.setup();
    renderWithProviders(<SemestersTab />);
    await user.click(await screen.findByRole("button", { name: "Edit Fall 2026" }));
    const form = screen.getByRole("button", { name: "Save changes" }).closest("form") as HTMLElement;
    await user.clear(within(form).getByLabelText("Ends"));
    await user.type(within(form).getByLabelText("Ends"), "2027-01-10");
    await user.click(within(form).getByRole("button", { name: "Save changes" }));
    expect(sent(fetchMock, "PATCH")?.body).toMatchObject({ name: "Fall 2026", ends_on: "2027-01-10", weekend_days: [4, 5] });
    await user.click(screen.getByRole("button", { name: "Remove holiday Victory Day" }));
    expect(sent(fetchMock, "DELETE")?.path).toBe("/admin/semesters/1/holidays/7");
  });
});

describe("campus data", () => {
  test("changes a building without losing its place on the map, raised ground floor included", async () => {
    const [first, ...others] = CAMPUS.buildings;
    const raised = { ...first, footprint: { x: -28, z: 0, w: 40, d: 18, rotation: 0, base: 5 } };
    const fetchMock = stubApi({ "/campuses": [{ ...CAMPUS, buildings: [raised, ...others] }], "/admin/buildings/10": raised });
    const user = userEvent.setup();
    renderWithProviders(<CampusTab />);
    await user.click(await screen.findByRole("button", { name: "Edit Academic Building 1" }));
    await user.clear(screen.getByLabelText(/Departments that use it/));
    await user.type(screen.getByLabelText(/Departments that use it/), "cse, eee, cse");
    await user.click(screen.getByRole("button", { name: "Save building" }));
    expect(sent(fetchMock, "PATCH")).toEqual({
      path: "/admin/buildings/10",
      body: { name: "Academic Building 1", departments: ["CSE", "EEE"], floors: 2, footprint: { x: -28, z: 0, w: 40, d: 18, rotation: 0, base: 5 }, model_url: null },
    });
  });

  test("adds a building the map places itself", async () => {
    const fetchMock = stubApi({ "/campuses": [CAMPUS], "/admin/buildings": { id: 12 } });
    const user = userEvent.setup();
    renderWithProviders(<CampusTab />);
    await user.click(await screen.findByRole("button", { name: "Add a building to Main Campus" }));
    const form = screen.getByRole("button", { name: "Add building" }).closest("form") as HTMLElement;
    await user.type(within(form).getByLabelText("Code in routines"), "AB3");
    await user.type(within(form).getByLabelText("Name"), "Third");
    await user.click(within(form).getByRole("button", { name: "Add building" }));
    expect(sent(fetchMock, "POST")?.body).toEqual({ campus_id: 1, code: "AB3", name: "Third", departments: [], floors: 1, footprint: null, model_url: null });
  });

  test("renames a room, and asks before deleting one", async () => {
    const fetchMock = stubApi({ "/campuses": [CAMPUS], "/admin/aliases": [], "/admin/rooms/1": CAMPUS.buildings[0]?.floors[0]?.rooms[0] });
    const user = userEvent.setup();
    renderWithProviders(<RoomsTab />);
    const code = await screen.findByLabelText("Code of 101");
    await user.clear(code);
    await user.type(code, "101A");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(sent(fetchMock, "PATCH")?.body).toEqual({ code: "101A", type: "classroom", capacity: 40 });
    const row = code.closest("tr") as HTMLElement;
    await user.click(within(row).getByRole("button", { name: "Delete" }));
    expect(sent(fetchMock, "DELETE")).toBeNull();
    await user.click(within(row).getByRole("button", { name: "Delete it" }));
    expect(sent(fetchMock, "DELETE")?.path).toBe("/admin/rooms/1");
  });
});

test("a refused role change is explained", async () => {
  stubApi({
    "/admin/users": [{ id: 1, email: "admin@example.edu", role: "admin", created_at: "2026-12-06T04:00:00Z" }],
    "/admin/users/1": refusal(409, "last_admin", "The last admin cannot step down."),
  });
  const user = userEvent.setup();
  renderWithProviders(<UsersTab />);
  await user.selectOptions(await screen.findByLabelText("Role for admin@example.edu"), "student");
  expect(await screen.findByText("The last admin cannot step down.")).toBeInTheDocument();
});

test("the audit log names people, not numbers", async () => {
  const entry = { action: "upload.approve", target: "upload:3", detail: null, at: "2026-12-06T04:00:00Z" };
  stubApi({ "/admin/audit": [{ ...entry, id: 1, actor_id: 4, actor_email: "mod@example.edu" }, { ...entry, id: 2, actor_id: null, actor_email: null }] });
  renderWithProviders(<AuditTab />);
  expect(await screen.findByText("mod@example.edu")).toBeInTheDocument();
  expect(screen.getByText("system")).toBeInTheDocument();
});

describe("changes for one day", () => {
  const block = { start: "08:30", end: "10:00", kind: "class", course_code: "CSE101", teacher: null, session_id: 9, override_id: null, disputed: false, cancelled: false, note: null };
  const override = { id: 4, room_id: 3, on_date: "2030-01-06", kind: "closure", start_time: null, end_time: null, session_id: null, course_code: null, note: "Exam" };

  function renderTab() {
    const fetchMock = stubApi({
      "/campuses": [CAMPUS],
      "/moderation/overrides": [override],
      "/moderation/overrides/4": {},
      "/rooms/1/schedule": { room_id: 1, on_date: "2030-01-06", closed_reason: null, blocks: [block, { ...block, session_id: 10, cancelled: true, course_code: "CSE102" }] },
    });
    renderWithProviders(<OverridesTab />);
    return fetchMock;
  }

  test("adds a makeup class only to a room that exists", async () => {
    const user = userEvent.setup();
    const fetchMock = renderTab();
    await screen.findByText(/AB1-201/, { selector: "span" });
    await user.type(screen.getByLabelText(/^Room/), "AB9-1");
    expect(screen.getByText("No room with that code")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save change" })).toBeDisabled();
    await user.clear(screen.getByLabelText(/^Room/));
    await user.type(screen.getByLabelText(/^Room/), "ab1 101");
    await user.type(screen.getByLabelText("From"), "10:00");
    await user.type(screen.getByLabelText("To"), "11:30");
    await user.type(screen.getByLabelText("Course"), "CSE101");
    await user.click(screen.getByRole("button", { name: "Save change" }));
    expect(sent(fetchMock, "POST")?.body).toMatchObject({ room_id: 1, kind: "makeup", start_time: "10:00", end_time: "11:30", course_code: "CSE101", note: null });
  });

  test("cancels one class of the day, and undoes a change", async () => {
    const user = userEvent.setup();
    const fetchMock = renderTab();
    await screen.findByText(/AB1-201/, { selector: "span" });
    await user.selectOptions(screen.getByLabelText("Change"), "cancellation");
    expect(screen.getByText("Pick a room to see its classes.")).toBeInTheDocument();
    await user.type(screen.getByLabelText(/^Room/), "AB1-101");
    await user.click(await screen.findByRole("button", { name: "Cancel this class" })); // CSE102 already is
    expect(sent(fetchMock, "POST")?.body).toMatchObject({ kind: "cancellation", session_id: 9, start_time: null });
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(sent(fetchMock, "DELETE")?.path).toBe("/moderation/overrides/4");
  });
});
