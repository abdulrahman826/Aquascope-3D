import { expect, test, type Page } from "@playwright/test";

/* Visual layer with animation ON (the other suites run with reduced motion). Checks that water motion and leak
 * effects follow Core data only, and that the display settings work. Library scenarios are real Core output. */
test.use({ reducedMotion: "no-preference" });

const noLive = (page: Page) => page.route("**/live/**", (r) => r.fulfill({ status: 502, body: "" }));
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

test("reference network: no flow data, so no water motion and no leak", async ({ page }) => {
  await page.goto("/#/command");
  const c = page.getByTestId("network-canvas");
  await expect(c).toHaveAttribute("data-moving-pipes", "0");
  await expect(c).toHaveAttribute("data-leaks", "0");
  await expect(c).toHaveAttribute("data-animating", "no");
});

test("72 h scenario: water moves only in flow-meter pipes; a leak appears only with simulator truth", async ({
  page,
}) => {
  await load(page, "abrupt-leak-22-medium");
  await page.goto("/#/command");
  const c = page.getByTestId("network-canvas");
  const moving = Number(await c.getAttribute("data-moving-pipes"));
  expect(moving).toBeGreaterThan(0);
  expect(moving).toBeLessThanOrEqual(2); // two flow meters in Net1
  await expect(c).toHaveAttribute("data-animating", "yes");
  await expect(c).toHaveAttribute("data-leaks", "0"); // the AI's hypothesis is never drawn as a leak
  await page.getByLabel(/Show the injected fault/).check();
  await expect(c).toHaveAttribute("data-leaks", "1");
  // a sensor fault never shows a leak, truth or not
  await load(page, "sensor-drift-11-medium");
  await page.goto("/#/command");
  await page.getByLabel(/Show the injected fault/).check();
  await expect(page.getByTestId("network-canvas")).toHaveAttribute("data-leaks", "0");
});

test("96 h remediation run: every pipe has Core flow; the leak stops when Core's leak outflow stops", async ({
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
