import { defineConfig } from "@playwright/test";

// Uses the installed Google Chrome (channel "chrome"); no browser download.
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 120_000,
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:4173",
    channel: "chrome",
    acceptDownloads: true,
    viewport: { width: 1600, height: 900 },
  },
  webServer: {
    command: "npm run preview",
    url: "http://localhost:4173",
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
