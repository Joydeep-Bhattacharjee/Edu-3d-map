import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes, useLocation } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";

import { getToken, signOut } from "../../auth/session";
import { refusal, renderWithProviders, sent, stubApi } from "../../test/renderWithProviders";
import SignInPage from "./SignInPage";

function Elsewhere() {
  return <p>at {useLocation().pathname}</p>;
}

async function signInAt(route: string) {
  const user = userEvent.setup();
  renderWithProviders(
    <Routes>
      <Route path="/sign-in" element={<SignInPage />} />
      <Route path="*" element={<Elsewhere />} />
    </Routes>,
    { route },
  );
  await user.type(screen.getByLabelText("University email"), "Student@Example.edu");
  await user.click(screen.getByRole("button", { name: "Sign in" }));
}

afterEach(async () => {
  await signOut();
  vi.unstubAllGlobals();
});

describe("SignInPage", () => {
  test("signs in and continues where the link pointed", async () => {
    const fetchMock = stubApi({ "/auth/dev-login": { access_token: "abc" } });
    await signInAt("/sign-in?next=/admin");
    expect(await screen.findByText("at /admin")).toBeInTheDocument();
    expect(sent(fetchMock, "POST")?.body).toEqual({ email: "student@example.edu" });
    expect(getToken()).toBe("abc");
  });

  test.each(["//evil.example", "https://evil.example", "/\\evil.example"])("never leaves the site for %s", async (next) => {
    stubApi({ "/auth/dev-login": { access_token: "abc" } });
    await signInAt(`/sign-in?next=${encodeURIComponent(next)}`);
    expect(await screen.findByText("at /upload")).toBeInTheDocument();
  });

  test("says why an email is refused", async () => {
    stubApi({ "/auth/dev-login": refusal(403, "email_domain", "Use your university email.") });
    await signInAt("/sign-in");
    expect(await screen.findByRole("alert")).toHaveTextContent("Use your university email.");
    await waitFor(() => expect(screen.getByRole("button", { name: "Sign in" })).toBeEnabled());
    expect(getToken()).toBeNull();
  });
});
