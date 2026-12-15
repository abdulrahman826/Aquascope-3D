// Drives the live acceptance journey once against a running preview (http://localhost:4173) and a running AquaScope
// Main, saving a screenshot per step. A development aid for visual review; the gated test is tests/joint/*.spec.ts.
//   node scripts/journey-probe.mjs <out-dir> [pipe] [reveal-key]
import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const out = path.resolve(process.argv[2] ?? "test-results/journey-probe");
const pipe = process.argv[3] ?? "121";
const key = process.argv[4] ?? "";
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const errors = [];
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("pageerror", (e) => errors.push(String(e)));
const shot = async (n) => page.screenshot({ path: path.join(out, `${n}.png`) });
const t0 = Date.now();
const log = (m) => console.log(`${((Date.now() - t0) / 1000).toFixed(1)}s ${m}`);

await page.goto("http://localhost:4173/#/");
await page.getByTestId("twin-canvas").waitFor();
await page.waitForTimeout(1500);
await shot("01-home");
await page.locator("summary", { hasText: "Components" }).click();
await page.getByRole("button", { name: `Pipe ${pipe}`, exact: true }).click();
await page.getByTestId("introduce-leak-open").click();
await page.getByTestId("leak-run").waitFor();
await shot("02-introduce");
await page.getByTestId("leak-run").click();
log("leak requested");
await page.getByTestId("live-investigate").waitFor({ timeout: 60_000 });
log("observed");
await page.getByTestId("twin-time").fill("120");
await page.waitForTimeout(800);
await shot("03-observed");
await page.getByTestId("live-investigate").click();
await page.getByTestId("live-decision").waitFor({ timeout: 120_000 });
log(`decision: ${await page.getByTestId("live-decision").getAttribute("data-kind")}`);
await shot("04-findings");
const approve = page.locator("[data-testid^=approve-]").first();
if (await approve.count()) {
  await approve.click();
  await page.getByTestId("confirm-approve").click();
} else await page.getByTestId("live-abstain").click();
await page.getByTestId("live-outcome").waitFor({ timeout: 120_000 });
log(`outcome: ${await page.getByTestId("live-outcome").getAttribute("data-verdict")}`);
await shot("05-outcome");
await page.getByTestId("live-show-after").click();
await page.getByTestId("twin-time").fill("40");
await page.waitForTimeout(800);
await shot("06-after");
if (key) {
  await page.getByLabel("Facilitator key").fill(key);
  await page.getByTestId("live-reveal-go").click();
  await page.getByTestId("live-truth").waitFor({ timeout: 30_000 });
  log("revealed");
  await page.getByTestId("twin-time").fill("110");
  await page.waitForTimeout(800);
  await shot("07-revealed");
}
console.log(JSON.stringify({ errors }, null, 1));
await browser.close();
