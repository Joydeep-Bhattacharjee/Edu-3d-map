/**
 * Smoke tests against a real API with seeded placeholder data.
 * The API uses its own SQLite file (backend/var/e2e.db), never the dev database.
 */
import { defineConfig, devices } from "@playwright/test";

const API_PORT = 8100;
const WEB_PORT = 5174;
const python =
  process.env.CT_E2E_PYTHON ?? (process.platform === "win32" ? ".venv\\Scripts\\python.exe" : ".venv/bin/python");

export default defineConfig({
  testDir: "./e2e",
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: `http://127.0.0.1:${WEB_PORT}`,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "mobile", use: { ...devices["Pixel 7"] } },
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
  ],
  webServer: [
    {
      command: `${python} -m app.seed --reset && ${python} -m uvicorn app.main:create_app --factory --port ${API_PORT}`,
      cwd: "../backend",
      url: `http://127.0.0.1:${API_PORT}/healthz`,
      // Set every value a developer's backend/.env might change (e.g. for Supabase): e2e signs in
      // as made-up @example.edu users on its own SQLite database.
      env: {
        CT_DATABASE_URL: "sqlite:///var/e2e.db",
        CT_AUTH_MODE: "dev",
        CT_UPLOAD_DIR: "var/e2e-uploads",
        CT_ALLOWED_EMAIL_DOMAINS: "",
        CT_ADMIN_EMAILS: "",
        CT_SUPABASE_JWKS_URL: "",
        CT_JWT_ISSUER: "",
      },
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      // Explicit host: on Windows "localhost" can bind IPv6 only, while the probe uses 127.0.0.1.
      command: "npm run dev -- --strictPort --host 127.0.0.1",
      url: `http://127.0.0.1:${WEB_PORT}`,
      // Empty Supabase values beat frontend/.env.local, so the page offers dev sign-in.
      env: {
        CT_API_PROXY: `http://127.0.0.1:${API_PORT}`,
        CT_WEB_PORT: String(WEB_PORT),
        VITE_SUPABASE_URL: "",
        VITE_SUPABASE_ANON_KEY: "",
      },
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
