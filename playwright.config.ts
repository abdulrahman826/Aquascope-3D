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
    // camera tweens and the intro off by default in tests; tests/e2e/visual.spec.ts covers motion on
    reducedMotion: "reduce",
  },
  webServer: {
    command: "npm run preview",
    url: "http://localhost:4173",
    // PW_REUSE=1: test against an already running `npm run preview` of this checkout (it serves the current dist/)
    reuseExistingServer: process.env.PW_REUSE === "1",
    timeout: 60_000,
  },
});
