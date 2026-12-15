import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs";

/* Analysis journeys A–G and edge cases, on the production build (npm run preview) in real Chrome.
 * Library scenarios are real AquaScope Main output (contract 2.0 packages). Anything under /api/live in THESE tests is
 * intercepted and SYNTHETIC: it tests how the UI behaves when Main is absent, failing, slow or returns bad data. The real
 * Main + real 3D journeys are in tests/joint/ (npm run test:joint). */

type Entry = {
  key: string;
  event_class: string;
  category: string;
  diagnosis_status: string;
  decision: string;
};
const manifest = JSON.parse(fs.readFileSync("library/manifest.json", "utf8")) as { scenarios: Entry[] };
/* eslint-disable @typescript-eslint/no-explicit-any */
const sec = (k: string, role: string, name: string): any =>
  JSON.parse(fs.readFileSync(`library/packages/${k}/${role}/${name}.json`, "utf8")).data;
const runs = (k: string) => sec(k, "reveal", "remediation").interventions as Record<string, any>;
/** A library scenario where Main recommends an action and Main's outcome for it is resolved (Journey C). */
const resolvedRec = manifest.scenarios.find((e) => {
  const rec = sec(e.key, "operator", "decisions").plan.recommendation;
  if (!["isolate_pipe", "restore_valve", "restore_pump"].includes(rec.kind)) return false;
  return runs(e.key)[`${rec.kind}:${rec.target}`]?.outcome.resolved === true;
})!;
/** A ranked (not eligible) action Main recorded, whose outcome is ineffective (Journey D). */
const ineffective = manifest.scenarios
  .flatMap((e) =>
    (sec(e.key, "operator", "decisions").plan.ranked as any[])
      .filter((r) => r.kind === "isolate_pipe" && r.eligible === false)
      .map((r) => ({ key: e.key, target: r.target as string, run: runs(e.key)[`isolate_pipe:${r.target}`] })),
  )
  .find((x) => x.run && x.run.outcome.resolved === false && x.run.outcome.ineffective_or_harmful === true)!;
const ambiguous = manifest.scenarios.find((e) => e.diagnosis_status === "AMBIGUOUS_DIAGNOSIS")!;
const abstainPlan = manifest.scenarios.find(
  (e) => sec(e.key, "operator", "decisions").plan.ranked.length === 0,
)!;

const noLive = (page: Page) => page.route("**/api/live/**", (r) => r.fulfill({ status: 502, body: "" }));
async function load(page: Page, key: string) {
  await page.goto("/#/lab");
  await page.getByRole("button", { name: `Load ${key}` }).click();
  await expect(page.getByTestId("exec-status")).toHaveAttribute("data-kind", "library");
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("aquascope3d.onboarded.v1", "1"));
});

test("Journey A · leak investigation: diagnosis, evidence timeline, truth only on request", async ({
  page,
}) => {
  await noLive(page);
  await load(page, "abrupt-leak-22-medium");
  await expect(page.getByTestId("scenario-mode")).toHaveText(/pre-generated · Main [0-9a-f]{7}/);
  await page.getByRole("link", { name: "Investigation", exact: true }).click();
  const main = page.getByRole("main", { name: "Investigation" });
  await expect(main.getByText("AI diagnosis")).toBeVisible();
  await expect(main.locator(".hyps li").first()).toContainText("class probability");
  const events = main.getByTestId("events");
  await expect(events).toContainText("Telemetry starts: 145 samples");
  await expect(events).not.toContainText("Fault injected"); // truth hidden by default
  await expect(main).toContainText("The detector scores 144 of the 145 samples");
  await main.getByLabel(/Show the injected fault/).check();
  await expect(events).toContainText("Fault injected: Abrupt leak at link 22 (simulator truth)");
  await expect(main.getByRole("region", { name: "AI conclusion vs injected fault" })).toBeVisible();
});

test("Journey B · ambiguous diagnosis is shown as ambiguous, never as a single answer", async ({ page }) => {
  await noLive(page);
  await load(page, ambiguous.key);
  await page.goto("/#/investigation");
  await expect(page.getByRole("main", { name: "Investigation" })).toContainText("AMBIGUOUS_DIAGNOSIS");
  await load(page, abstainPlan.key);
  await page.goto("/#/interventions");
  await expect(page.getByTestId("no-candidates")).toContainText("abstains from proposing an intervention");
  await expect(page.locator("[data-candidate]")).not.toHaveCount(0);
});

test("Journey C · approving Main's recommendation: result only after approval, resolved per Main", async ({
  page,
}) => {
  await noLive(page);
  await load(page, resolvedRec.key);
  await page.goto("/#/interventions");
  await expect(page.getByTestId("verification")).toHaveCount(0);
  await expect(page.getByText("Nothing has been executed.")).toBeVisible();
  const rec = (await page.getByTestId("recommendation").innerText()).trim();
  await page.getByRole("button", { name: `Approve ${rec}` }).click();
  await page.getByRole("button", { name: "Confirm approval" }).click();
  const v = page.getByTestId("verification");
  await expect(v.getByTestId("final-status")).toHaveText("Resolved");
  await expect(v).toContainText("Pre-generated by AquaScope Main when the library was built");
  await expect(v).toContainText("does not show that the same action works in other scenarios");
  await expect(v.getByRole("region", { name: "Remediation verification view" })).toContainText(
    "Separate timeline from the 72 h scenario",
  );
  await expect(v.locator("canvas")).toHaveCount(1);
  await expect(v.getByTestId("rem-time")).toHaveText(/^96\.0 h/); // 96 h remediation slider: 48–96 h only
});

test("Journey D · an ineffective intervention is reported as Main reports it", async ({ page }) => {
  await noLive(page);
  await load(page, ineffective.key);
  await page.goto("/#/interventions");
  await page.getByRole("button", { name: `Approve isolate pipe ${ineffective.target}` }).click();
  await expect(page.getByRole("dialog", { name: "Confirm approval" })).toContainText("not eligible");
  await page.getByRole("button", { name: "Confirm approval" }).click();
  await expect(page.getByTestId("final-status")).toHaveText("Not resolved");
  await expect(page.getByTestId("harmful")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Approve / })).toHaveCount(0); // one approval per scenario
});

test("Journey E · the Operator Exercise is still there, separate from the library", async ({ page }) => {
  await page.goto("/#/exercise");
  await expect(page.getByRole("main", { name: "Facilitator start" })).toBeVisible();
  expect(manifest.scenarios.some((e) => e.key.includes("incident"))).toBe(false);
});

test("Journey F · Evidence Centre: published figures with their conditions, and every case", async ({
  page,
}) => {
  await page.goto("/#/evidence");
  const card = (id: string) => page.getByTestId(`card-${id}`);
  await expect(card("classification")).toContainText("macro-F1 0.923");
  await expect(card("calibration")).toContainText("ECE 0.047");
  await expect(card("coverage")).toContainText("79.8% confident");
  await expect(card("coverage")).toContainText("wrong when confident: 0.8%");
  await expect(card("localisation")).toContainText("top-1 42.5% · top-3 81.7%");
  await expect(card("measurement")).toContainText("132/134 = 98.5%");
  await expect(card("measurement")).toContainText("Not an overall accuracy");
  await expect(card("interventions")).toContainText("0% harmful");
  await expect(card("interventions")).toContainText("acts in 35%");
  await expect(card("interventions")).toContainText("resolves 61.7% but is ineffective or harmful in 33.8%");
  await expect(card("detection")).toContainText("96.1% detected");
  await expect(card("detection")).toContainText("0.2 false alarms per day");
  await expect(card("latency")).toContainText("p95 63.9 ms");
  // the published figures are the legacy-model benchmark; the corrected model's results are shown beside them
  await expect(page.getByTestId("hydraulic-model-note")).toContainText("aquascope-hyd-1");
  await expect(page.getByTestId("hydraulic-model-note")).toContainText("2.9%");
  await expect(page.getByTestId("recompute")).toContainText("39 published metrics");
  await expect(page.getByTestId("case-count")).toHaveText("600 of 600 test cases");
  await page.getByLabel("Filter cases by class").selectOption("abrupt_leak");
  await expect(page.getByTestId("case-count")).toHaveText("60 of 600 test cases");
  await expect(page.getByRole("main")).not.toContainText(/SCADA data was used|field-validated/i);
});

test("Journey G · offline: without Main the library still works and live runs are disabled", async ({
  page,
}) => {
  await noLive(page); // synthetic: Main absent
  await page.goto("/#/lab");
  await expect(page.getByTestId("live-status")).toContainText("not running");
  await expect(page.getByRole("radio", { name: /Live on AquaScope Main/ })).toBeDisabled();
  await load(page, "sensor-bias-11-medium");
  await expect(page.getByTestId("scenario-id")).toContainText("Sensor bias · 11");
});

test.describe("edge cases", () => {
  test("reload restores the library scenario", async ({ page }) => {
    await noLive(page);
    await load(page, "pump-disturbance-9-medium");
    await page.reload();
    await expect(page.getByTestId("exec-status")).toHaveAttribute("data-kind", "library");
    await expect(page.getByTestId("scenario-id")).toContainText("Pump slowdown");
    await page.getByRole("button", { name: "Clear scenario" }).click();
    await expect(page.getByTestId("scenario-id")).toHaveText("none yet");
  });

  test("missing and corrupt package files are rejected and nothing is shown", async ({ page }) => {
    await noLive(page);
    await page.route("**/library/packages/normal-net-none-87/operator/manifest.core.json", (r) =>
      r.fulfill({ status: 404, body: "" }),
    );
    await page.goto("/#/lab");
    await page.getByRole("button", { name: "Load normal-net-none-87" }).click();
    await expect(page.getByTestId("exec-status")).toHaveAttribute("data-kind", "failed");
    await expect(page.getByTestId("exec-status")).toContainText("HTTP 404");
    await page.route("**/library/packages/abrupt-leak-10-low/operator/observed.json", async (r) => {
      const b = Buffer.from(await (await r.fetch()).body());
      b[b.length - 3] = b[b.length - 3] === 0x31 ? 0x32 : 0x31;
      await r.fulfill({ status: 200, body: b, contentType: "application/json" });
    });
    await page.getByRole("button", { name: "Load abrupt-leak-10-low" }).click();
    await expect(page.getByTestId("exec-status")).toContainText("does not match");
    await expect(page.getByTestId("scenario-id")).toHaveText("none yet");
  });

  test("a library manifest that is not the built-in one is refused", async ({ page }) => {
    await noLive(page);
    await page.route("**/library/manifest.json", async (r) => {
      const t = (await (await r.fetch()).text()).replace("demonstration", "demonstratiom");
      await r.fulfill({ status: 200, body: t, contentType: "application/json" });
    });
    await page.goto("/#/lab");
    await expect(page.getByRole("main", { name: "Fault Laboratory" })).toContainText(
      "Scenario Library unavailable",
    );
  });

  test("unsupported faults are stated; only Main's mismatch levels can be requested", async ({ page }) => {
    // synthetic health answer so the live form can be shown; no session is ever started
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
    let sessions = 0;
    await page.route("**/api/live/sessions**", (r) => {
      sessions++;
      return r.fulfill({ status: 500, body: "" });
    });
    await page.goto("/#/lab");
    await page.getByText("Not supported by Core").click();
    await expect(page.getByText("Tank or reservoir faults")).toBeVisible();
    await expect(page.getByText("Two or more simultaneous faults")).toBeVisible();
    await page.getByRole("radio", { name: /Live on AquaScope Main/ }).check();
    const opts = await page.getByLabel("Model mismatch").locator("option").allInnerTexts();
    expect(opts).toEqual(["0", "0.05", "0.15"]);
    expect(sessions).toBe(0);
  });

  test("every route renders, and unknown hashes fall back to the 3D twin", async ({ page }) => {
    await noLive(page);
    for (const [id, name] of [
      ["twin", "3D water network"],
      ["command", "Command Centre"],
      ["lab", "Fault Laboratory"],
      ["investigation", "Investigation"],
      ["interventions", "Interventions"],
      ["evidence", "Evidence Centre"],
    ] as const) {
      await page.goto(`/#/${id}`);
      await expect(page.getByRole("main", { name })).toBeVisible();
    }
    await page.goto("/#/nonsense");
    await expect(page.getByRole("main", { name: "3D water network" })).toBeVisible();
  });
});
