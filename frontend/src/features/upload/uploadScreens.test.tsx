import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import type { ParsedFields, ParsedRow, RowIssue, Upload } from "../../api/types";
import { useSession } from "../../auth/session";
import { CAMPUS, SEMESTER } from "../../test/fixtures";
import { refusal, renderWithProviders, sent, stubApi } from "../../test/renderWithProviders";
import UploadDetailPage from "./UploadDetailPage";
import UploadPage from "./UploadPage";

beforeEach(() => useSession.setState({ token: "token" }));
afterEach(() => {
  useSession.setState({ token: null });
  vi.unstubAllGlobals();
});

const FIELDS: ParsedFields = {
  weekday: 6,
  start: "08:30",
  end: "10:00",
  course_code: "CSE101",
  section: "A",
  room_text: "101",
  room_id: 1,
  room_candidates: [],
  teacher: null,
};
const row = (id: number, issue: RowIssue | null = null, fields: Partial<ParsedFields> = {}): ParsedRow => ({
  id,
  row_index: id,
  raw_text: `raw ${id}`,
  fields: { ...FIELDS, ...fields },
  session_id: null,
  issue,
});
const upload = (extra: Partial<Upload>): Upload => ({
  id: 3,
  status: "parsed",
  semester_id: 1,
  section: { id: 5, department: "CSE", batch: "55", label: "A", is_expected: true },
  error: null,
  created_at: "2026-12-06T04:00:00Z",
  reviewed_at: null,
  review_note: null,
  has_file: true,
  uploader_email: null,
  copied_from: [],
  change: null,
  rows: [row(1)],
  ...extra,
});

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}
const PAGES = (
  <>
    <Where />
    <Routes>
      <Route path="/upload" element={<UploadPage />} />
      <Route path="/upload/:id" element={<UploadDetailPage />} />
    </Routes>
  </>
);

describe("sharing a routine", () => {
  const FORM = { "/semesters": [SEMESTER], "/uploads": [] };
  const pdf = (bytes = 10, name = "routine.pdf", type = "application/pdf") => new File([new Uint8Array(bytes)], name, { type });
  const fileInput = () => screen.getByLabelText(/Drop the routine PDF|\.pdf|PDF with selectable/);

  test("needs an account", () => {
    useSession.setState({ token: null });
    stubApi(FORM);
    renderWithProviders(PAGES, { route: "/upload" });
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/sign-in");
  });

  test("refuses other files and PDFs that are too big before sending them", async () => {
    const user = userEvent.setup({ applyAccept: false });
    const fetchMock = stubApi(FORM);
    renderWithProviders(PAGES, { route: "/upload?department=CSE&batch=55&section=A" });
    expect(screen.getByLabelText("Department")).toHaveValue("CSE");
    await user.click(screen.getByRole("button", { name: "Upload PDF" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Choose a PDF first");
    await user.upload(fileInput(), pdf(10, "routine.png", "image/png"));
    expect(screen.getByRole("alert")).toHaveTextContent("Choose a PDF file.");
    await user.upload(fileInput(), pdf(5 * 1024 * 1024 + 1));
    expect(screen.getByRole("alert")).toHaveTextContent("over 5 MB");
    expect(sent(fetchMock, "POST")).toBeNull();
  });

  test("a section without a PDF can be typed in", async () => {
    const user = userEvent.setup();
    const fetchMock = stubApi({ ...FORM, "/campuses": [CAMPUS], "/uploads/manual": upload({ rows: [] }), "/uploads/3": upload({ rows: [] }) });
    renderWithProviders(PAGES, { route: "/upload" });
    await user.type(screen.getByLabelText("Department"), "CSE");
    await user.type(screen.getByLabelText("Batch"), "55");
    await user.type(screen.getByLabelText("Section"), "A");
    await user.click(screen.getByRole("button", { name: "Enter rows manually instead" }));
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/upload/3"));
    expect(sent(fetchMock, "POST")).toEqual({ path: "/uploads/manual", body: { semester_id: null, department: "CSE", batch: "55", section_label: "A" } });
  });

  test("lists earlier uploads with what is left to do", async () => {
    stubApi({ ...FORM, "/uploads": [{ ...upload({}), row_count: 8, issue_count: 2 }] });
    renderWithProviders(PAGES, { route: "/upload" });
    expect(await screen.findByRole("link", { name: /CSE · 55 · A.*8 rows.*2 to fix/ })).toHaveAttribute("href", "/upload/3");
  });
});

describe("checking what was read", () => {
  function renderUpload(data: Upload, patchAnswer: unknown = data) {
    const fetchMock = stubApi({ "/campuses": [CAMPUS], "/uploads/3": data, "/uploads/3/rows": patchAnswer });
    renderWithProviders(PAGES, { route: "/upload/3" });
    return fetchMock;
  }

  test("a row with a problem blocks submitting until something is changed", async () => {
    const user = userEvent.setup();
    const bad = row(2, "ambiguous_room", { room_id: null, room_text: "201", room_candidates: [3, 5] });
    const fetchMock = renderUpload(upload({ rows: [row(1), bad] }));
    const submit = await screen.findByRole("button", { name: "Submit for review" });
    expect(submit).toBeDisabled();
    expect(screen.getByText(/Row 2: More than one building has this room/)).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "AB2-301" }));
    expect(screen.getByText("→ AB2-301")).toBeInTheDocument();
    await user.click(submit);
    const body = sent(fetchMock, "PATCH")?.body as { rows: Record<string, unknown>[]; submit: boolean };
    expect(body.submit).toBe(true);
    expect(body.rows[1]).toMatchObject({ id: 2, room_id: 5 });
    expect(body.rows[1]).not.toHaveProperty("raw_text");
  });

  test("a new room text is matched again by the server", async () => {
    const user = userEvent.setup();
    const fetchMock = renderUpload(upload({}));
    const room = await screen.findByLabelText("Row 1 room");
    await user.clear(room);
    await user.type(room, "AB1-202");
    await user.selectOptions(screen.getByLabelText("Row 1 day"), "Mon");
    await user.clear(screen.getByLabelText("Row 1 section"));
    await user.click(screen.getByRole("button", { name: "Save and check" }));
    expect(sent(fetchMock, "PATCH")?.body).toMatchObject({ submit: false, rows: [{ id: 1, room_text: "AB1-202", room_id: null, weekday: 0, section: null }] });
  });

  test("rows can be added and removed", async () => {
    const user = userEvent.setup();
    const fetchMock = renderUpload(upload({}));
    await user.click(await screen.findByRole("button", { name: "Add row" }));
    await user.type(screen.getByLabelText("Row 2 course"), "CSE205");
    await user.click(screen.getByRole("button", { name: "Remove row 1" }));
    await user.click(screen.getByRole("button", { name: "Save and check" }));
    const body = sent(fetchMock, "PATCH")?.body as { rows: Record<string, unknown>[] };
    expect(body.rows).toHaveLength(1);
    expect(body.rows[0]).toMatchObject({ course_code: "CSE205" });
    expect(body.rows[0]).not.toHaveProperty("id");
  });

  test("a failed save keeps what the student typed", async () => {
    const user = userEvent.setup();
    renderUpload(upload({}), refusal(500, "error", "The server had a problem."));
    const course = await screen.findByLabelText("Row 1 course");
    await user.clear(course);
    await user.type(course, "CSE999");
    await user.click(screen.getByRole("button", { name: "Save and check" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The server had a problem.");
    expect(screen.getByLabelText("Row 1 course")).toHaveValue("CSE999");
  });

  test.each([
    ["failed", { error: "This PDF is a scan.", rows: [] }, "This PDF is a scan."],
    ["parsing", { rows: [] }, /Reading your PDF/],
    ["submitted", {}, /A moderator will review it/],
    ["approved", {}, /Approved and published/],
    ["auto_published", {}, /already published for your section/],
    ["rejected", { review_note: "Old routine" }, "Rejected: Old routine"],
  ] as const)("says what %s means", async (status, extra, text) => {
    renderUpload(upload({ status, ...extra } as Partial<Upload>));
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Submit for review" })).not.toBeInTheDocument();
  });

  test("a broken link is explained", () => {
    stubApi({});
    renderWithProviders(PAGES, { route: "/upload/abc" });
    expect(screen.getByText("That upload link is not valid.")).toBeInTheDocument();
  });
});
