import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

const net = JSON.parse(readFileSync("packages/primary-leak/operator/network.json", "utf8")).data;

async function ready(page: Page) {
  await page.goto("/");
  await expect(page.getByText("package verified")).toBeVisible();
  await expect(page.locator(".scene-label").first()).toBeVisible();
}
const inspector = (page: Page) => page.getByRole("region", { name: "Component inspector" });

test("network renders every package component and nothing else", async ({ page }) => {
  await ready(page);
  const labels = await page.locator(".scene-label").allTextContents();
  expect(labels.filter((l) => /^(junction|reservoir|tank) /.test(l))).toHaveLength(11);
  expect(labels.filter((l) => /^(pipe|pump) /.test(l))).toHaveLength(13);
  const html = await page.content();
  expect(html).not.toContain("leak_pipe");
  await expect(page.getByText("Schematic layout, not to scale.")).toBeVisible();
  const renderer = await page.evaluate(
    () => (window as unknown as { __AQ3D_PERF__: { renderer: string } }).__AQ3D_PERF__.renderer,
  );
  expect(renderer.length).toBeGreaterThan(0);
});

test("node:9 and link:9 are distinct components with package values", async ({ page }) => {
  await ready(page);
  const sel = page.getByRole("combobox", { name: "Select component" });
  await sel.selectOption("node:9");
  await expect(inspector(page).getByRole("heading", { level: 3 })).toContainText("reservoir 9");
  await expect(inspector(page)).toContainText("node:9");
  await sel.selectOption("link:9");
  await expect(inspector(page).getByRole("heading", { level: 3 })).toContainText("pump 9");
  await expect(inspector(page)).toContainText("not provided (pump)");
  await sel.selectOption("link:110");
  const pipe = net.links.find((l: { id: string }) => l.id === "110");
  await expect(inspector(page)).toContainText(`${pipe.length_m.toFixed(1)} m`);
  await expect(inspector(page)).toContainText("network.json");
});

async function clickComponent(page: Page, ref: string) {
  const at = await page.evaluate(
    (r) =>
      (
        window as unknown as { __AQ3D_PERF__: { project(r: string): [number, number] | null } }
      ).__AQ3D_PERF__.project(r),
    ref,
  );
  await page.mouse.click(at![0], at![1]);
}

test("clicking components in the 3D view selects them; empty space clears", async ({ page }) => {
  await ready(page);
  const h3 = inspector(page).getByRole("heading", { level: 3 });
  await clickComponent(page, "node:21");
  await expect(h3).toContainText("junction 21");
  await clickComponent(page, "link:9");
  await expect(h3).toContainText("pump 9");
  await clickComponent(page, "node:9");
  await expect(h3).toContainText("reservoir 9");
  await clickComponent(page, "link:112");
  await expect(h3).toContainText("pipe 112");
  const c =
    (await page.getByTestId("network-canvas").boundingBox()) ?? (await page.locator("canvas").boundingBox());
  await page.mouse.click(c!.x + 20, c!.y + c!.height - 20);
  await expect(inspector(page)).toContainText("Select a component");
});

test("timeline scrubber is discrete and the final sample is unscored", async ({ page }) => {
  await ready(page);
  await expect(page.getByTestId("time-readout")).toContainText("sample 145/145");
  await expect(page.locator(".tl-row.det")).toContainText("unscored sample");
  await page.getByRole("button", { name: "Previous sample" }).click();
  await expect(page.getByTestId("time-readout")).toContainText("sample 144/145");
  await expect(page.getByText(/144 scores for 145 samples/)).toBeVisible();
});

test("selecting a pressure sensor shows observed, model and residual with sources", async ({ page }) => {
  await ready(page);
  await page.getByRole("button", { name: "Select sensor P 22" }).click();
  const obs = inspector(page).locator('[data-visibility="observed"].block');
  await expect(obs).toContainText("Pressure (observed)");
  await expect(obs).toContainText("Core nominal model");
  await expect(obs).toContainText("not a leak effect");
  await expect(obs).toContainText("observed.json");
});
