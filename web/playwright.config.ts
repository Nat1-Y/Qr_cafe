import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.E2E_BASE_URL || "http://localhost:3000";

// Smoke test of the whole ordering path against a running stack (web + API +
// a throwaway database seeded with `pnpm db:seed-qr-demo`). CI starts that
// stack; see .github/workflows/ci.yml. Locally:
//   E2E_BASE_URL=http://localhost:3200 E2E_GUEST_URL=<guest link from the seed> pnpm e2e
// Set E2E_CHROME=1 to use the installed Chrome instead of Playwright's own.
export default defineConfig({
  testDir: "./e2e",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    // Screens open in Amharic; the tests read the English words.
    storageState: {
      cookies: [
        {
          name: "qr_lang",
          value: "en",
          domain: new URL(baseURL).hostname,
          path: "/",
          expires: -1,
          httpOnly: false,
          secure: false,
          sameSite: "Lax",
        },
      ],
      origins: [],
    },
    // Staff and guests' phones are in the branch's time zone. Screens ask for
    // "today" in the device's zone, so a UTC browser (CI) near midnight would
    // ask for the wrong day.
    timezoneId: process.env.E2E_TIMEZONE || "Africa/Addis_Ababa",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "phone",
      use: {
        ...devices["Pixel 7"],
        ...(process.env.E2E_CHROME ? { channel: "chrome" } : {}),
      },
    },
  ],
});
