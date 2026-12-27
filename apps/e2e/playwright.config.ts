import { defineConfig, devices } from "@playwright/test";

import { WEB_ORIGIN } from "./src/addresses.js";

const inCi = process.env.CI !== undefined;

export default defineConfig({
  testDir: "tests",
  // The web app is built for one address of the API, so one test at a time uses it.
  workers: 1,
  fullyParallel: false,
  // A test that fails now and then has a cause. A second try would hide it.
  retries: 0,
  forbidOnly: inCi,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: inCi ? [["list"], ["github"], ["html", { open: "never" }]] : [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: WEB_ORIGIN,
    locale: "id-ID",
    // Not where the days of Iuno are counted, so a test fails when the browser's own time zone is used.
    timezoneId: "America/New_York",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    actionTimeout: 15_000,
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "android", use: devices["Pixel 7"] },
    { name: "iphone", use: devices["iPhone 15"] },
  ],
  webServer: {
    command: "pnpm --filter @iuno/web start",
    url: WEB_ORIGIN,
    // Another one that runs already could be a different build.
    reuseExistingServer: false,
  },
});
