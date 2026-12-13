import { expect, test } from "@playwright/test";

const REVEAL_NAMES = /truth|verification|counterfactuals|evaluation|link\.json|reveal/;

test("first visit: three onboarding cards; 'Create a fault' leads to the Fault Laboratory", async ({
  page,
}) => {
  await page.goto("/#/command");
  const welcome = page.getByRole("dialog", { name: "Welcome" });
  await expect(welcome.locator(".card")).toHaveCount(3);
  await expect(welcome).toContainText("No value is field data.");
  await welcome.getByRole("link", { name: "Create a fault" }).click();
  await expect(page).toHaveURL(/#\/lab$/);
  await expect(page.getByRole("main", { name: "Fault Laboratory" })).toContainText("Create a fault");
  await page.goto("/#/command");
  await expect(page.getByRole("dialog", { name: "Welcome" })).toHaveCount(0); // shown once
});

test("Command Centre: 3D twin is the hero, components inspectable, no scenario claimed, no reveal requested", async ({
  page,
}) => {
  const urls: string[] = [];
  page.on("request", (r) => urls.push(r.url()));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/command");
  await page.getByRole("button", { name: "Explore the network first" }).click();

  const nav = page.getByRole("navigation", { name: "Experiences" });
  await expect(nav.getByRole("link")).toHaveText([
    /3D Twin/,
    /Command Centre/,
    /Fault Laboratory/,
    /Investigation/,
    /Interventions/,
    /Evidence Centre/,
    /Operator Exercise/,
  ]);
  await expect(nav.getByRole("link", { name: "Command Centre" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByTestId("scenario-id")).toHaveText("none yet");
  await expect(page.locator(".scene-label").first()).toBeVisible();

  const share = () =>
    page.getByTestId("hero-viewport").evaluate((el) => {
      const r = el.getBoundingClientRect();
      return (r.width * r.height) / (innerWidth * innerHeight);
    });
  expect(await share()).toBeGreaterThanOrEqual(0.65);
  await page.getByRole("button", { name: "Hide panel" }).click();
  expect(await share()).toBeGreaterThan(0.85);
  await page.getByRole("button", { name: "Show panel" }).click();

  await page.getByLabel("Select component").selectOption("link:9");
  await expect(page.getByTestId("inspector-body")).toContainText("pump 9");
  await expect(page.getByTestId("inspector-body")).toContainText("not provided (pump)");
  await expect(page.getByTestId("state-legend").locator("li")).toHaveCount(8);
  expect(urls.filter((u) => REVEAL_NAMES.test(new URL(u).pathname))).toEqual([]);
});

test("without a scenario, the scenario pages say so and offer the Fault Laboratory; nothing is simulated", async ({
  page,
}) => {
  for (const name of ["Investigation", "Interventions"]) {
    await page.goto(`/#/${name.toLowerCase()}`);
    const main = page.getByRole("main", { name });
    await expect(main.getByTestId("no-scenario")).toBeVisible();
    await expect(main.getByRole("link", { name: "Create a fault" })).toHaveAttribute("href", "#/lab");
    await expect(main.locator("canvas")).toHaveCount(0);
  }
  await expect(page.getByText(/Not built yet/)).toHaveCount(0);
});
