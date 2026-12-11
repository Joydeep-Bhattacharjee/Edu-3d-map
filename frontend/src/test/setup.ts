import "@testing-library/jest-dom/vitest";
import { cleanup, configure } from "@testing-library/react";
import { afterEach } from "vitest";

configure({ asyncUtilTimeout: 5_000 }); // a whole page is slow to appear while every test file runs at once

afterEach(() => {
  cleanup();
  localStorage.clear();
});
