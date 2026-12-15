import { defineConfig } from "@playwright/test";

/* Joint tests: the REAL AquaScope Main (started and stopped by the tests themselves, tests/joint/main.ts) and the
 * REAL AquaScope 3D production build, in the installed Chrome. Nothing about Main is mocked here.
 *   AQUASCOPE_MAIN_DIR   path of the AquaScope Main checkout (default ../aquascope)
 * Main listens on 127.0.0.1:8079; the preview on 4174 proxies /api there. */
export const JOINT_MAIN_PORT = 8079;
export default defineConfig({
  testDir: "tests/joint",
  timeout: 240_000,
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:4174",
    channel: "chrome",
    viewport: { width: 1600, height: 900 },
    reducedMotion: "reduce",
  },
  webServer: {
    // its own port; --bypass-lock lets it run beside a developer's own preview on 4173
    command: "npx vite preview --port 4174 --strictPort --bypass-lock",
    url: "http://localhost:4174",
    reuseExistingServer: false,
    timeout: 60_000,
    env: { AQUASCOPE_MAIN_URL: `http://127.0.0.1:${JOINT_MAIN_PORT}` },
  },
});
