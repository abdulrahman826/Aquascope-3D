import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs";

/* The home experience: the 3D network fills the screen; panels are small and on demand. Every value checked here is
 * compared with AquaScope Main's own file: the nominal model in the shipped exercise package (contract 2.0). */
const nominal = JSON.parse(fs.readFileSync("packages/incident-c/operator/nominal.json", "utf-8")).data
  .full_state as {
  flow_L_s: Record<string, number[]>;
  pressure_m: Record<string, number[]>;
};
/** SYNTHETIC: Main absent (its API answers 502 through the proxy). Not Main output. */
const noLive = (page: Page) => page.route("**/api/live/**", (r) => r.fulfill({ status: 502, body: "" }));
test.beforeEach(async ({ page }) => {
  await noLive(page);
});
const canvas = (page: Page) => page.getByTestId("network-canvas");
const pick = async (page: Page, name: string) => {
  const ex = page.locator(".twin-explorer");
  if (!(await ex.evaluate((e) => (e as HTMLDetailsElement).open))) await ex.locator("summary").click();
  await ex.getByRole("button", { name, exact: true }).click();
};

test("opens into the full-screen 3D network: no dashboard, no diagnosis, Main's water in every pipe", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByRole("main", { name: "3D water network" })).toBeVisible();
  // the canvas covers the whole window; the chrome on top of it is small
  const cover = await page.getByTestId("twin-canvas").evaluate((el) => {
    const r = el.getBoundingClientRect();
    return (r.width * r.height) / (innerWidth * innerHeight);
  });
  expect(cover).toBeGreaterThan(0.99);
  const chrome = await page.evaluate(() =>
    [".twin-top", ".twin-strip", ".twin-explorer", ".twin-inspect"]
      .flatMap((s) => [...document.querySelectorAll(s)])
      .reduce((a, el) => {
        const r = el.getBoundingClientRect();
        return a + r.width * r.height;
      }, 0),
  );
  expect(chrome / (1600 * 900)).toBeLessThan(0.12);
  await expect(page.getByTestId("twin-inspector")).toHaveCount(0); // only once something is selected
  await expect(page.getByText(/diagnosis|hypothes|probabilit/i)).toHaveCount(0);
  await expect(page.locator(".scene-label")).toHaveCount(0); // no labels everywhere
  await expect(canvas(page)).toHaveAttribute("data-view", "infrastructure");
  // Main's normal-network model: water moves in all 13 links
  await expect(canvas(page)).toHaveAttribute("data-moving-pipes", "13");
  await expect(page.getByTestId("water-source")).toContainText("Main's model of the NORMAL network");
  await expect(page.getByTestId("water-source")).toContainText("surroundings illustrative, not a real place");
  await expect(page.locator(".build")).toContainText("build ");
  await expect(page.getByTestId("twin-status")).toContainText("Normal operation");
});

test("a pipe, a junction, the pump and the tank show only what Main gives, from Main's own numbers", async ({
  page,
}) => {
  await page.goto("/");
  await expect(canvas(page)).toHaveAttribute("data-moving-pipes", "13");
  await pick(page, "Pipe 22");
  const ins = page.getByTestId("twin-inspector");
  await expect(ins.getByRole("heading", { level: 2 })).toHaveText("Pipe 22");
  await expect(ins).toContainText("305 mm");
  await expect(ins).toContainText("1609 m");
  await expect(ins.getByTestId("inspect-flow")).toContainText(
    `${nominal.flow_L_s["22"]![0]!.toFixed(2)} L/s`,
  );
  await expect(ins).toContainText("No meter on this pipe");
  // time moves the reading with Main's series
  await page.getByTestId("twin-time").fill("60");
  await expect(ins.getByTestId("inspect-flow")).toContainText(
    `${Math.abs(nominal.flow_L_s["22"]![60]!).toFixed(2)} L/s`,
  );
  await ins.getByRole("button", { name: "Junction 22" }).click();
  await expect(ins.getByRole("heading", { level: 2 })).toHaveText("Junction 22");
  await expect(ins.getByTestId("inspect-pressure")).toContainText(
    `${nominal.pressure_m["22"]![60]!.toFixed(2)} m`,
  );
  await expect(ins).toContainText("Readings exist only in a Main scenario"); // sensor: no invented reading
  await pick(page, "Pump 9");
  await expect(ins).toContainText("not in Main's data");
  await expect(ins.getByTestId("inspect-flow")).toContainText(
    `${nominal.flow_L_s["9"]![60]!.toFixed(2)} L/s`,
  );
  await pick(page, "Tank 2");
  await expect(ins).toContainText("not in Main's export");
  await page.keyboard.press("Escape");
  await expect(ins).toHaveCount(0);
});

test("every panel can be hidden for a full-screen view, and brought back", async ({ page }) => {
  await page.goto("/");
  await pick(page, "Pipe 12");
  await page.getByTestId("hide-ui").click();
  for (const s of [".twin-top", ".twin-strip", ".twin-explorer", ".twin-inspect", ".twin-note"])
    await expect(page.locator(s)).toHaveCount(0);
  await expect(canvas(page)).toBeVisible();
  await page.keyboard.press("h");
  await expect(page.locator(".twin-top")).toBeVisible();
  await page.getByTestId("hide-ui").click();
  await page.getByTestId("show-ui").click();
  await expect(page.locator(".twin-strip")).toBeVisible();
});

test("view modes switch the scene; analysis pages stay reachable", async ({ page }) => {
  await page.goto("/");
  for (const [b, v] of [
    ["Underground", "underground"],
    ["X-ray", "xray"],
    ["Schematic", "schematic"],
    ["Infrastructure", "infrastructure"],
  ] as const) {
    await page.getByRole("group", { name: "View" }).getByRole("button", { name: b }).click();
    await expect(canvas(page)).toHaveAttribute("data-view", v);
  }
  await page.locator(".twin-menu summary").click();
  await page
    .getByRole("navigation", { name: "Analysis" })
    .getByRole("link", { name: "Operator Exercise" })
    .click();
  await expect(page).toHaveURL(/#\/exercise$/);
});

test("Introduce leak without Main: Main's pre-generated run plays from before onset; the leak follows the time", async ({
  page,
}) => {
  await page.goto("/");
  await pick(page, "Pipe 112");
  await page.getByTestId("introduce-leak-open").click();
  const d = page.getByTestId("introduce-leak");
  await expect(d).toHaveAttribute("data-phase", "unavailable");
  await d.getByRole("radio", { name: /Large/ }).check();
  await d.getByRole("button", { name: "Load Main's pre-generated run" }).click();
  await expect(d).toHaveCount(0);
  await expect(page.getByTestId("twin-status")).toContainText("Leak on pipe 112 · Main pre-generated run");
  await expect(page.getByTestId("twin-inspector").getByRole("heading", { level: 2 })).toHaveText("Pipe 112");
  // reduced motion: no autoplay; the view opens 4 samples (2 h) before Main's onset, so no leak yet
  await expect(canvas(page)).toHaveAttribute("data-leaks", "0");
  await expect(page.getByTestId("twin-status")).toContainText("leak starts");
  const s0 = Number(await page.getByTestId("twin-clock").getAttribute("data-sample"));
  await page.getByTestId("twin-time").fill(String(s0 - 1 + 4));
  await expect(canvas(page)).toHaveAttribute("data-leaks", "1");
  await expect(page.getByTestId("twin-status")).toContainText("leaking since");
  await expect(page.getByTestId("twin-inspector")).toContainText("Normal network");
  // the normal network for comparison: no leak drawn there
  await page.getByRole("group", { name: "Water" }).getByRole("button", { name: "Normal" }).click();
  await expect(canvas(page)).toHaveAttribute("data-leaks", "0");
  await page.getByRole("group", { name: "Water" }).getByRole("button", { name: "With leak" }).click();
  await expect(canvas(page)).toHaveAttribute("data-leaks", "1");
  // back before the onset: the leak goes away again (replay)
  await page.getByTestId("twin-time").fill(String(s0 - 1));
  await expect(canvas(page)).toHaveAttribute("data-leaks", "0");
  // clear returns to the normal network
  await page.getByRole("button", { name: "Clear" }).click();
  await expect(page.getByTestId("twin-status")).toContainText("Normal operation");
});
