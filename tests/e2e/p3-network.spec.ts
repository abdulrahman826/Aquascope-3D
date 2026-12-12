import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { startSession } from "./helpers";

const net = JSON.parse(readFileSync("packages/primary-leak/operator/network.json", "utf8")).data;

async function ready(page: Page) {
  await startSession(page);
  await expect(page.getByText("package verified")).toBeVisible();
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

test("inspector telemetry equals the package values at chosen samples", async ({ page }) => {
  const obs = JSON.parse(readFileSync("packages/primary-leak/operator/observed.json", "utf8")).data.telemetry;
  const nom = JSON.parse(readFileSync("packages/primary-leak/operator/nominal.json", "utf8")).data;
  const nomP = nom.nominal_model.pressure;
  await ready(page);
  await page.getByRole("button", { name: "Select sensor P 22" }).click();
  const slider = page.getByRole("slider", { name: "Time sample" });
  for (const i of [0, 47, 96, 144]) {
    await slider.fill(String(i));
    await expect(page.getByTestId("time-readout")).toContainText(`sample ${i + 1}/145`);
    const block = inspector(page).locator('[data-visibility="observed"].block');
    await expect(block.locator(".kv", { hasText: "Pressure (observed)" })).toContainText(
      `${obs.pressure["22"][i].toFixed(2)} m`,
    );
    await expect(block.locator(".kv", { hasText: "Core nominal model" })).toContainText(
      `${nomP["22"][i].toFixed(2)} m`,
    );
  }
  await page.getByRole("button", { name: "Select sensor Q 110" }).click();
  await slider.fill("100");
  await expect(inspector(page).locator(".kv", { hasText: "Flow (observed)" })).toContainText(
    `${obs.flow["110"][100].toFixed(2)} L/s`,
  );
});

test("Replay from the last sample restarts from the first and drives the 3D view's time label", async ({
  page,
}) => {
  await ready(page);
  await expect(page.getByTestId("time-readout")).toContainText("sample 145/145");
  const tintAt145 = await page.getByTestId("scene-time").getAttribute("data-sample");
  expect(tintAt145).toBe("145");
  await page.getByRole("button", { name: "Replay" }).click();
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
  await expect(page.getByTestId("scene-time")).not.toHaveAttribute("data-sample", "145");
  const s1 = Number(await page.getByTestId("scene-time").getAttribute("data-sample"));
  expect(s1).toBeLessThan(30);
  await expect
    .poll(async () => Number(await page.getByTestId("scene-time").getAttribute("data-sample")))
    .toBeGreaterThan(s1 + 3);
  await page.getByRole("button", { name: "Pause" }).click();
  const scene = page.getByTestId("scene-time");
  await expect(scene).toContainText(/sample \d+\/145/);
  await expect(page.getByTestId("time-readout")).toContainText(
    `sample ${await scene.getAttribute("data-sample")}/145`,
  );
});
