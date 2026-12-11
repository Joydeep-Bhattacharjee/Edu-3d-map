import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Route, Routes, useLocation } from "react-router";

import type { Role } from "../../api/types";
import { useSession } from "../../auth/session";
import { CAMPUS } from "../../test/fixtures";
import { renderWithProviders, stubApi } from "../../test/renderWithProviders";
import AdminPage from "./AdminPage";

function Where() {
  return <output aria-label="path">{useLocation().pathname}</output>;
}

function renderAdmin(role: Role, route = "/admin") {
  stubApi({
    "/me": { id: 1, email: `${role}@example.edu`, role },
    "/campuses": [CAMPUS],
    "/semesters": [],
    "/moderation/uploads": [],
    "/moderation/conflicts": [],
    "/moderation/reports": [],
  });
  return renderWithProviders(
    <>
      <Where />
      <Routes>
        <Route path="/admin/*" element={<AdminPage />} />
      </Routes>
    </>,
    { route },
  );
}

describe("AdminPage navigation", () => {
  beforeEach(() => useSession.setState({ token: "token" }));
  afterEach(() => {
    useSession.setState({ token: null });
    vi.unstubAllGlobals();
  });

  test("opens the first tab", async () => {
    renderAdmin("moderator");
    const queue = await screen.findByRole("link", { name: "Upload queue" });
    await waitFor(() => expect(queue).toHaveAttribute("aria-current", "page"));
    expect(screen.getByLabelText("path")).toHaveTextContent(/^\/admin\/queue$/);
  });

  test("moves between tabs without nesting the path", async () => {
    const user = userEvent.setup();
    renderAdmin("moderator");
    await user.click(await screen.findByRole("link", { name: "Conflicts" }));
    expect(screen.getByLabelText("path")).toHaveTextContent(/^\/admin\/conflicts$/);
    await user.click(screen.getByRole("link", { name: "Reports" }));
    expect(screen.getByLabelText("path")).toHaveTextContent(/^\/admin\/reports$/);
  });

  test("an unknown or forbidden tab goes back to the first one", async () => {
    renderAdmin("moderator", "/admin/users");
    await screen.findByRole("link", { name: "Upload queue" });
    await waitFor(() => expect(screen.getByLabelText("path")).toHaveTextContent(/^\/admin\/queue$/));
    expect(screen.queryByRole("link", { name: "Users" })).not.toBeInTheDocument();
  });
});
