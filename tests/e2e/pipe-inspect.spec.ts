import { expect, test, type Page } from "@playwright/test";

/* 2D/3D pipe inspection: deep link by Core's canonical pipe id, isolated pipe view, safe errors, no stale state,
 * and no hidden truth in the operator view (DOM or network). Core's own pipe ids come from the verified package. */
const noLive = (page: Page) => page.route("**/live/**", (r) => r.fulfill({ status: 502, body: "" }));
test.beforeEach(async ({ page }) => {
  await noLive(page);
});

test("opens the isolated pipe by canonical id, with Core's data and no damage claims", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  const bodies: string[] = [];
  page.on("response", async (r) => {
    if (/\.(json|txt)(\?|$)/.test(r.url())) bodies.push(await r.text().catch(() => ""));
  });
  await page.goto("/#pipe/11");
  const root = page.getByTestId("pipe-inspect");
  await expect(root).toBeVisible();
  await expect(root).toHaveAttribute("data-pipe", "11");
  await expect(page.getByTestId("pipe-canvas")).toBeVisible();
  await expect(root.getByText("Pipe ID")).toBeVisible();
  await expect(root.getByText("Material")).toBeVisible();
  await expect(root.getByText("not in Core's data").first()).toBeVisible();
  const text = (await root.innerText()).toLowerCase();
  for (const w of ["simulated ground truth", "crack", "confirmed_simulated", "burst"])
    expect(text).not.toContain(w);
  // no operator-visible file carries a damage record
  await page.waitForTimeout(300);
  for (const b of bodies) expect(b).not.toMatch(/"damage_type"|crack_length_mm|CONFIRMED_SIMULATED/);
  expect(errors).toEqual([]);
});

test("an unknown pipe id is a safe message, not a crash or a made-up pipe", async ({ page }) => {
  await page.goto("/#pipe/NOPE99");
  await expect(page.getByTestId("pipe-unknown")).toBeVisible();
  await expect(page.getByTestId("pipe-canvas")).toHaveCount(0);
  await page.goto("/#pipe/%3Cscript%3E"); // hostile id is not even routed to the inspector
  await expect(page.getByTestId("pipe-inspect")).toHaveCount(0);
});

test("a node id is never treated as a pipe id", async ({ page }) => {
  await page.goto("/#pipe/J11"); // junction-style id: no such pipe
  await expect(page.getByTestId("pipe-unknown")).toBeVisible();
});

test("selecting another pipe replaces the view (no stale state); Close returns to the network", async ({
  page,
}) => {
  await page.goto("/#pipe/11");
  await expect(page.getByTestId("pipe-inspect")).toHaveAttribute("data-pipe", "11");
  await page.evaluate(() => (location.hash = "#pipe/21"));
  await expect(page.getByTestId("pipe-inspect")).toHaveAttribute("data-pipe", "21");
  await expect(page.getByText("Pipe 21", { exact: true }).first()).toBeVisible();
  await page.getByTestId("pipe-close").click();
  await expect(page.getByTestId("twin-canvas")).toBeVisible();
  await expect(page.getByTestId("pipe-inspect")).toHaveCount(0);
});

test("Fit to view, Reset view and network-context mode work", async ({ page }) => {
  await page.goto("/#pipe/11");
  await page.getByRole("button", { name: "Fit to view" }).click();
  await page.getByRole("button", { name: "Reset view" }).click();
  await expect(page.getByTestId("pipe-canvas")).toBeVisible();
  await page.getByRole("button", { name: "Network context" }).click();
  await expect(page.getByTestId("twin-canvas")).toBeVisible();
});

test("the network twin offers Inspect pipe in 3D for a selected pipe", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("twin-canvas")).toBeVisible();
  const ex = page.locator(".twin-explorer");
  if (!(await ex.evaluate((e) => (e as HTMLDetailsElement).open))) await ex.locator("summary").click();
  await ex.getByRole("button", { name: /^Pipe 11$/ }).click();
  await page.getByTestId("inspect-pipe-open").click();
  await expect(page.getByTestId("pipe-inspect")).toHaveAttribute("data-pipe", "11");
});
