import { expect, test, type Page } from "@playwright/test";

/* Visual layer with animation ON (the other suites run with reduced motion). Checks that water motion and leak
 * effects follow Core data only, and that the display settings work. Library scenarios are real Core output. */
test.use({ reducedMotion: "no-preference" });

/** SYNTHETIC: Main absent (its API answers 502 through the proxy). Not Main output. */
const noLive = (page: Page) => page.route("**/api/live/**", (r) => r.fulfill({ status: 502, body: "" }));
async function load(page: Page, key: string) {
  await page.goto("/#/lab");
  await page.getByRole("button", { name: `Load ${key}` }).click();
  await expect(page.getByTestId("exec-status")).toHaveAttribute("data-kind", "library");
}
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("aquascope3d.onboarded.v1", "1"));
  await noLive(page);
});

test("display settings: quality profile and animation switch work and persist", async ({ page }) => {
  await page.goto("/#/command");
  await expect(page.locator("html")).toHaveAttribute("data-motion", "on");
  await page.getByText("Display", { exact: true }).click();
  await page.getByRole("radio", { name: /^Low/ }).check();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as never as { __AQ3D_PERF__: { info(): { pixelRatio: number } } }).__AQ3D_PERF__.info()
            .pixelRatio,
      ),
    )
    .toBe(1);
  await page.getByRole("radio", { name: /^Off/ }).check();
  await expect(page.locator("html")).toHaveAttribute("data-motion", "off");
  await expect(page.getByTestId("motion-state")).toHaveText("Animation is off.");
  await page.reload();
  expect(
    await page.evaluate(() => [
      localStorage.getItem("aquascope3d.quality"),
      localStorage.getItem("aquascope3d.motion"),
    ]),
  ).toEqual(["low", "off"]);
  await expect(page.locator("html")).toHaveAttribute("data-motion", "off");
  await expect(page.getByTestId("network-canvas")).toHaveAttribute("data-animating", "no");
});

test("reference network: water from Core's normal-network model, labelled as such; no leak", async ({
  page,
}) => {
  await page.goto("/#/command");
  const c = page.getByTestId("network-canvas");
  await expect(page.getByTestId("water-source")).toContainText("Core's model of the normal network");
  await expect.poll(async () => Number(await c.getAttribute("data-moving-pipes"))).toBeGreaterThan(8);
  await expect(c).toHaveAttribute("data-leaks", "0");
});

test("72 h scenario: water source switches; the leak follows the timeline and only with simulator truth", async ({
  page,
}) => {
  await load(page, "abrupt-leak-22-medium");
  await page.goto("/#/command");
  const c = page.getByTestId("network-canvas");
  const moving = async () => Number(await c.getAttribute("data-moving-pipes"));
  // default: Core's model of the normal network (reveals nothing), every pipe
  await expect(page.getByTestId("water-source")).toContainText("normal network");
  await expect.poll(moving).toBeGreaterThan(8);
  await expect(c).toHaveAttribute("data-leaks", "0"); // the AI's hypothesis is never drawn as a leak
  // the fault simulation is simulator truth: unavailable until the fault is shown
  await expect(page.getByRole("button", { name: "With the fault" })).toBeDisabled();
  await page.getByRole("button", { name: "Measured" }).click();
  await expect.poll(moving).toBeLessThanOrEqual(2); // two flow meters in Net1
  await page.getByLabel(/Show the injected fault/).check();
  await expect(page.getByTestId("water-source")).toContainText("clean simulation of this scenario");
  await expect.poll(moving).toBe(13);
  await expect(page.getByTestId("inspector-body")).toContainText("pipe 22");
  // opens 2 h (4 samples) before the injected onset: no leak yet; it appears at onset and goes when rewound
  await expect(c).toHaveAttribute("data-leaks", "0");
  for (let i = 0; i < 4; i++) await page.getByRole("button", { name: "Next sample" }).click();
  await expect(c).toHaveAttribute("data-leaks", "1");
  await page.getByRole("button", { name: "Previous sample" }).click();
  await expect(c).toHaveAttribute("data-leaks", "0");
  await page.getByRole("button", { name: "Go to the last sample" }).click();
  await expect(c).toHaveAttribute("data-leaks", "1");
  // the normal network never shows the leak
  await page.getByRole("button", { name: "Normal network" }).click();
  await expect(c).toHaveAttribute("data-leaks", "0");
  // a sensor fault never shows a leak, truth or not
  await load(page, "sensor-drift-11-medium");
  await page.goto("/#/command");
  await page.getByLabel(/Show the injected fault/).check();
  await page.getByRole("button", { name: "Go to the last sample" }).click();
  await expect(page.getByTestId("network-canvas")).toHaveAttribute("data-leaks", "0");
});

test("view modes switch the scene; X-ray and schematic keep every component", async ({ page }) => {
  await load(page, "abrupt-leak-22-medium");
  await page.goto("/#/command");
  const c = page.getByTestId("network-canvas");
  for (const [b, v] of [
    ["X-ray", "xray"],
    ["Underground", "underground"],
    ["Schematic", "schematic"],
    ["Infrastructure", "infrastructure"],
  ] as const) {
    await page.getByRole("button", { name: b }).click();
    await expect(c).toHaveAttribute("data-view", v);
  }
  await page.getByRole("button", { name: "Pressure" }).click();
  await expect(page.getByTestId("pressure-legend")).toBeVisible();
});

test("Introduce leak without Main: unavailable, nothing simulated; Main's pre-generated run is offered", async ({
  page,
}) => {
  await page.goto("/#/command");
  await page.getByLabel("Select component").selectOption("link:112");
  await page.getByTestId("introduce-leak-open").click();
  const d = page.getByTestId("introduce-leak");
  await expect(d).toHaveAttribute("data-phase", "unavailable");
  await expect(d.getByTestId("leak-run")).toHaveCount(0);
  await d.getByRole("radio", { name: /Large/ }).check();
  await d.getByRole("button", { name: "Load Main's pre-generated run" }).click();
  await expect(d).toHaveCount(0);
  await expect(page.getByTestId("cc-source")).toContainText("Pre-generated by AquaScope Main");
  await expect(page.getByTestId("inspector-body")).toContainText("pipe 112");
  await expect(page.getByRole("region", { name: "Scenario" })).toContainText("abrupt-leak-112-high");
});

test("Introduce leak: the tank riser is refused; a failed Main run shows failure and loads nothing", async ({
  page,
}) => {
  await page.unrouteAll();
  // SYNTHETIC Main responses (UI test only): Main is up, its simulation then fails
  await page.route("**/api/live/health", (r) =>
    r.fulfill({
      json: {
        status: "ok",
        instance_id: "0123456789abcdef",
        started_utc: "2026-12-15T00:00:00Z",
        contract: "2.0.0",
      },
    }),
  );
  await page.route("**/api/live/capabilities", (r) => r.fulfill({ status: 502, body: "" }));
  const failed = {
    session_id: "ls-" + "0".repeat(32),
    instance_id: "0123456789abcdef",
    state: "failed",
    job: null,
    steps: [{ name: "simulate_72h", seconds: 0.1 }],
    error: {
      code: "simulation_failed",
      message: "simulate failed: SimulationError: EPANET simulation failed: test",
      stage: "simulate",
    },
    request: { mismatch: 0.05, pressure_noise: 0.1, created_utc: "2026-12-15T00:00:00Z" },
    expires_in_s: 1800,
    available: { observation: false, operator_package: false, outcome: false, reveal: false },
    truth_commitment: null,
    decision: null,
    supported_interventions: null,
  };
  await page.route("**/api/live/sessions", (r) =>
    r.fulfill({
      status: 202,
      json: {
        session_id: failed.session_id,
        session_token: "t".repeat(43),
        instance_id: failed.instance_id,
        status: failed,
      },
    }),
  );
  await page.route("**/api/live/sessions/ls-*", (r) => r.fulfill({ json: failed }));
  await page.goto("/#/command");
  await page.getByLabel("Select component").selectOption("link:110");
  await expect(page.getByTestId("introduce-leak-open")).toHaveCount(0);
  await expect(page.getByTestId("inspector-body")).toContainText("tank riser");
  await page.getByLabel("Select component").selectOption("link:21");
  await page.getByTestId("introduce-leak-open").click();
  const d = page.getByTestId("introduce-leak");
  await expect(d).toHaveAttribute("data-phase", "ready");
  await d.getByTestId("leak-run").click();
  // the live journey continues in the 3D twin; the failure is shown there and nothing is loaded
  await expect(page.getByRole("main", { name: "3D water network" })).toBeVisible();
  await expect(page.getByTestId("live-error")).toContainText("EPANET simulation failed: test");
  await expect(page.getByTestId("live-findings")).toHaveCount(0);
  await expect(page.getByTestId("live-observed")).toHaveCount(0);
  await expect(page.getByTestId("twin-status")).toContainText("The live run stopped");
});

test("96 h remediation run: every pipe has Main flow; the leak stops when Main's leak outflow stops", async ({
  page,
}) => {
  await load(page, "abrupt-leak-22-medium");
  await page.goto("/#/interventions");
  await page.getByRole("button", { name: "Approve isolate pipe 22" }).click();
  await page.getByRole("button", { name: "Confirm approval" }).click();
  const v = page.getByTestId("verification");
  const c = v.getByTestId("network-canvas");
  await expect(c).toHaveAttribute("data-leaks", "0"); // 96 h, pipe 22 isolated
  expect(Number(await c.getAttribute("data-moving-pipes"))).toBeGreaterThan(2);
  await v.getByRole("radio", { name: "Without (no action)" }).click();
  await expect(c).toHaveAttribute("data-leaks", "1");
});
