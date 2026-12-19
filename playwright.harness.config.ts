import { defineConfig } from "@playwright/test";

// Visual harness for the damage geometry: vite dev server (not the production build), installed Chrome.
export default defineConfig({
  testDir: "tests/harness",
  timeout: 90_000,
  workers: 1,
  reporter: [["list"]],
  use: { baseURL: "http://127.0.0.1:4180", channel: "chrome", viewport: { width: 900, height: 600 } },
  webServer: {
    command: "npx vite --port 4180 --strictPort --host 127.0.0.1",
    url: "http://127.0.0.1:4180/tests/harness/index.html",
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
