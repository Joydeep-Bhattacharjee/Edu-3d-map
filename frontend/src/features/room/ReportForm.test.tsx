import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";

import { useSession } from "../../auth/session";
import { refusal, renderWithProviders, sent, stubApi } from "../../test/renderWithProviders";
import { ReportForm } from "./ReportForm";

afterEach(() => {
  useSession.setState({ token: null });
  vi.unstubAllGlobals();
});

async function report(note: string) {
  useSession.setState({ token: "token" });
  const user = userEvent.setup();
  renderWithProviders(<ReportForm roomId={1} roomLabel="AB1-101" />);
  await user.click(screen.getByRole("button", { name: "Report a wrong status" }));
  await user.type(screen.getByLabelText("What is wrong?"), note);
  await user.click(screen.getByRole("button", { name: "Send report" }));
}

describe("ReportForm", () => {
  test("asks visitors to sign in", () => {
    renderWithProviders(<ReportForm roomId={1} roomLabel="AB1-101" />);
    expect(screen.getByRole("link", { name: "Sign in" })).toBeInTheDocument();
  });

  test("sends the note to the moderators", async () => {
    const fetchMock = stubApi({ "/reports": {} });
    await report("  Class moved to 405 ");
    expect(await screen.findByRole("status")).toHaveTextContent("A moderator will check AB1-101.");
    expect(sent(fetchMock, "POST")).toEqual({ path: "/reports", body: { room_id: 1, note: "Class moved to 405" } });
  });

  test("a note of spaces is not sent", async () => {
    const fetchMock = stubApi({ "/reports": {} });
    await report("     ");
    expect(sent(fetchMock, "POST")).toBeNull();
  });

  test("shows the daily limit", async () => {
    stubApi({ "/reports": refusal(429, "rate_limited", "Too many reports today.") });
    await report("Wrong again");
    expect(await screen.findByRole("alert")).toHaveTextContent("Too many reports today.");
  });
});
