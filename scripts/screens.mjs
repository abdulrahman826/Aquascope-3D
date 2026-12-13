// Screenshots of every major page on the discrete GPU: node scripts/screens.mjs (needs npm run preview on :4173)
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";

const dir = "docs/screenshots";
mkdirSync(dir, { recursive: true });
const browser = await chromium.launch({
  channel: "chrome",
  headless: false,
  args: ["--force_high_performance_gpu"],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
await page.addInitScript(() => {
  localStorage.setItem("aquascope3d.onboarded.v1", "1");
  sessionStorage.setItem("aquascope3d.intro.v1", "1");
});
await page.route("**/live/**", (r) => r.fulfill({ status: 502, body: "" }));
const base = "http://localhost:4173/#/";
const shot = async (name) => {
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${dir}/${name}.png` });
  console.log(name);
};
await page.goto(base + "command");
await shot("01-command-reference");
await page.goto(base + "lab");
await shot("02-fault-laboratory");
await page.getByRole("button", { name: "Load abrupt-leak-22-medium", exact: true }).click();
await page.goto(base + "command");
await page.getByLabel(/Show the injected fault/).check();
await page.getByRole("button", { name: "Next sample" }).click({ clickCount: 6 });
await page.locator("details.legend").evaluate((d) => d.removeAttribute("open"));
await shot("03-command-scenario-leak-truth");
await page.getByRole("button", { name: "Reset view" }).click();
await page.getByRole("button", { name: "Underground", exact: true }).click();
await shot("11-underground-cutaway");
await page.getByRole("button", { name: "X-ray", exact: true }).click();
await page.getByRole("button", { name: "Change", exact: true }).click();
await shot("12-xray-pressure-change");
await page.getByRole("button", { name: "Infrastructure", exact: true }).click();
await page.getByRole("button", { name: "Sensors", exact: true }).click();
await page.getByTestId("introduce-leak-open").click();
await shot("13-introduce-leak-dialog");
await page.getByRole("button", { name: "Cancel" }).click();
await page.getByLabel(/Show the injected fault/).uncheck();
await page.goto(base + "investigation");
await shot("04-investigation");
await page.goto(base + "interventions");
await shot("05-interventions-candidates");
await page.getByRole("button", { name: "Approve isolate pipe 22" }).click();
await page.getByRole("button", { name: "Confirm approval" }).click();
await page.getByTestId("rem-time").scrollIntoViewIfNeeded();
await shot("06-interventions-remediation-96h");
await page.goto(base + "evidence");
await shot("07-evidence-centre");
await page.goto(base + "exercise");
await shot("08-operator-exercise");
// narrow screen (phone width)
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(base + "command");
await shot("09-mobile-command");
await page.goto(base + "lab");
await shot("10-mobile-lab");
await browser.close();
