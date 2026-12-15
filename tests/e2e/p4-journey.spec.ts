import { expect, test, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  HAS_REVEAL,
  OPERATOR_DIR,
  PKG_ID,
  REVEAL_DIR,
  lockDecision,
  revealFiles,
  startSession,
  tabTo,
} from "./helpers";

const REVEAL_NAMES =
  /\/(reveal\/|truth\.json|verification\.json|counterfactuals\.json|evaluation\.json|link\.json)/;
/** The real scenario id names the true fault, so it is never written in the repo: read it from the local reveal. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const REVEAL = (f: string): any => JSON.parse(readFileSync(path.join(REVEAL_DIR, f), "utf8")).data;
const SCENARIO_ID: string | null = HAS_REVEAL ? REVEAL("truth.json").scenario_id : null;
/** Any fault-type-prefixed scenario id (Core's format), real or not. */
const ANY_SCENARIO_ID = /\b[a-z]+(?:_[a-z]+)*-[0-9a-f]{10}\b/;

function recordRequests(page: Page) {
  const urls: string[] = [];
  page.on("request", (r) => urls.push(r.url()));
  return urls;
}

async function noTruthInDom(page: Page) {
  expect(
    await page.locator('[data-visibility="simulator_truth"], [data-visibility="evaluation"]').count(),
  ).toBe(0);
  const html = await page.content();
  if (SCENARIO_ID) expect(html).not.toContain(SCENARIO_ID);
  expect(html).not.toMatch(ANY_SCENARIO_ID);
  expect(html).not.toContain("SIMULATOR VIEW");
  expect(await page.locator('input[type="file"]').count()).toBe(0);
}

test("operator stages show the evidence with its caveats, and no truth before the lock", async ({ page }) => {
  const urls = recordRequests(page);
  await startSession(page);
  const stage = page.locator("section.stage");
  await expect(stage).toContainText("class probability");
  await noTruthInDom(page);
  await page.getByRole("button", { name: /Next: Investigation/ }).click();
  await expect(stage).toContainText("pair probability");
  await expect(stage).toContainText("not the diagnosis class probability");
  await page.getByRole("button", { name: /Next: Measurement/ }).click();
  await expect(stage).toContainText("SIMULATED READING — not a field measurement.");
  await expect(page.getByTestId("measurement-warning")).toBeVisible();
  await expect(page.getByTestId("measurement-note")).toContainText(
    "hidden simulated network state plus gauge noise",
  );
  await page.getByRole("button", { name: /Next: Confirmation/ }).click();
  await expect(stage).toContainText("K-way posterior"); // value is package-specific; shown as Core's text
  await expect(stage).toContainText("NOT AN OPERATIONAL INSTRUCTION");
  await page.getByRole("button", { name: /Next: Decision/ }).click();
  await expect(page.getByRole("button", { name: "Lock decision" })).toBeDisabled();
  await noTruthInDom(page);
  expect(urls.filter((u) => REVEAL_NAMES.test(u))).toEqual([]);
});

test.describe("with the local reveal files", () => {
  test.skip(!HAS_REVEAL, "reveal files are local and git-ignored; not present in this checkout");

  test("full journey: lock, reveal, outcomes, receipt download, archive", async ({ page }) => {
    const urls = recordRequests(page);
    await startSession(page);
    await lockDecision(page, "act_now");
    expect(urls.filter((u) => REVEAL_NAMES.test(u))).toEqual([]);
    await expect(page.getByRole("navigation", { name: "Investigation stages" })).toHaveCount(0);

    await page.getByLabel("Reveal files").setInputFiles(revealFiles());
    await expect(page.getByTestId("commitment-verified")).toBeVisible();
    await expect(page.locator(".scene-banner")).toHaveText("SIMULATOR VIEW");
    // expected truth and outcomes come from the local reveal (never written in the repo)
    const gt = REVEAL("truth.json").ground_truth;
    await expect(page.getByTestId("truth")).toContainText(gt.event_class);
    await expect(page.getByTestId("truth")).toContainText(`link ${gt.location}`);
    const out = page.getByTestId("outcomes");
    const oc = REVEAL("counterfactuals.json").outcomes;
    for (const k of ["act_now", "investigate", "abstain"]) {
      const o = oc[k].outcome;
      await expect(out.locator(`[data-field="${k}.actual_leak_flow_L_s"]`)).toHaveText(
        `${o.actual_leak_flow_L_s.toPrecision(6)} L/s`,
      );
      await expect(out.locator(`[data-field="${k}.resolved"]`)).toHaveText(o.resolved ? "yes" : "no");
    }
    await expect(out.locator('th[data-choice="act_now"]')).toContainText("your decision");
    expect(urls.filter((u) => REVEAL_NAMES.test(u))).toEqual([]); // reveal came from the file input, never the network
    // the remediation simulation keeps its own axis, labelled with the hours it actually covers
    await expect(page.locator('figure[data-timeline="remediation_96h"]').first()).toContainText(
      "remediation simulation hours 48–96",
    );
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    await page.getByRole("button", { name: "Create Trust Receipt" }).click();
    const sha = (await page.getByTestId("receipt-sha").textContent())!.trim();
    const dl = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download Trust Receipt" }).click();
    const file = await (await dl).path();
    const bytes = readFileSync(file);
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(sha);
    const receipt = JSON.parse(bytes.toString("utf8"));
    expect(receipt.session.choice).toBe("act_now");
    expect(receipt.statements.join(" ")).toContain("It does not prove who produced the package");
    expect(receipt.verification.reveal.every((c: { status: string }) => c.status === "pass")).toBe(true);
    expect(receipt.session.events.map((e: { type: string }) => e.type)).toEqual([
      "facilitator_start",
      "locked",
      "reveal_verified",
      "receipt_created",
    ]);
    const archive = await page.evaluate(() =>
      JSON.parse(localStorage.getItem("aquascope3d.archive.v1") ?? "[]"),
    );
    expect(
      archive.some(
        (a: { kind: string; text: string }) => a.kind === "receipt" && a.text === bytes.toString("utf8"),
      ),
    ).toBe(true);
  });

  test("reload keeps the lock; reveal must be supplied again", async ({ page }) => {
    await startSession(page);
    await lockDecision(page, "investigate");
    await page.reload();
    await expect(page.getByTestId("lock-badge")).toContainText("Investigate, then act");
    await expect(page.getByRole("navigation", { name: "Investigation stages" })).toHaveCount(0);
    await expect(page.getByLabel("Reveal files")).toBeVisible();
    await page.getByLabel("Reveal files").setInputFiles(revealFiles());
    await expect(page.getByTestId("commitment-verified")).toBeVisible();
    await expect(page.locator('th[data-choice="investigate"]')).toContainText("your decision");
    const rec = await page.evaluate(() => JSON.parse(localStorage.getItem("aquascope3d.session.v1")!));
    expect(rec.events.map((e: { type: string }) => e.type)).toEqual([
      "facilitator_start",
      "locked",
      "restored",
      "reveal_verified",
    ]);
  });

  test("failed reveal stays locked and can be retried", async ({ page }) => {
    await startSession(page);
    await lockDecision(page, "abstain");
    // wrong files: the operator package instead of the reveal
    await page
      .getByLabel("Reveal files")
      .setInputFiles(["manifest.core.json", "network.json"].map((f) => path.join(OPERATOR_DIR, f)));
    await expect(page.getByTestId("reveal-failed")).toBeVisible();
    await expect(page.getByTestId("lock-badge")).toContainText("Abstain");
    // missing one file
    await page
      .getByLabel("Reveal files")
      .setInputFiles(revealFiles().filter((f) => !f.endsWith("truth.json")));
    await expect(page.getByTestId("reveal-failed")).toContainText("truth.json");
    await page.getByLabel("Reveal files").setInputFiles(revealFiles());
    await expect(page.getByTestId("commitment-verified")).toBeVisible();
  });

  test("keyboard-only journey to the receipt", async ({ page }) => {
    await page.goto("/#/exercise");
    await tabTo(page, page.getByLabel("Confirmation phrase"));
    await page.keyboard.type(`RESET ${PKG_ID}`);
    await page.keyboard.press("Enter");
    for (const name of [/Next: Investigation/, /Next: Measurement/, /Next: Confirmation/, /Next: Decision/]) {
      await tabTo(page, page.getByRole("button", { name }));
      await page.keyboard.press("Enter");
    }
    await tabTo(page, page.locator('[data-choice="investigate"]'));
    await page.keyboard.press("Space");
    await tabTo(page, page.getByRole("button", { name: "Lock decision" }));
    await page.keyboard.press("Enter");
    await tabTo(page, page.getByRole("button", { name: "Confirm lock" }));
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("lock-badge")).toBeVisible();
    await tabTo(page, page.getByLabel("Reveal files"));
    // the native file dialog cannot be driven from Playwright; files are set directly (documented limitation)
    await page.getByLabel("Reveal files").setInputFiles(revealFiles());
    await tabTo(page, page.getByRole("button", { name: "Create Trust Receipt" }));
    await page.keyboard.press("Enter");
    const dl = page.waitForEvent("download");
    await tabTo(page, page.getByRole("button", { name: "Download Trust Receipt" }));
    await page.keyboard.press("Enter");
    expect((await dl).suggestedFilename()).toMatch(/^trust-receipt-incident-c-[0-9a-f]{8}\.json$/);
  });
});

test("invalid stored record → recovery screen; raw record downloadable; reset starts a new session", async ({
  page,
}) => {
  await page.goto("/#/exercise");
  await page.evaluate(() => localStorage.setItem("aquascope3d.session.v1", '{"v":1,"choice":"everything"}'));
  await page.reload();
  await expect(page.getByRole("main", { name: "Session recovery" })).toContainText(
    "does not match the session-record schema",
  );
  const dl = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download raw record" }).click();
  expect(readFileSync(await (await dl).path(), "utf8")).toBe('{"v":1,"choice":"everything"}');
  await expect(page.getByRole("button", { name: "Start new session" })).toBeDisabled();
  await page.getByLabel("Confirmation phrase").fill(`RESET ${PKG_ID}`);
  await page.getByRole("button", { name: "Start new session" }).click();
  await expect(page.getByRole("navigation", { name: "Investigation stages" })).toBeVisible();
  const archive = await page.evaluate(() => JSON.parse(localStorage.getItem("aquascope3d.archive.v1")!));
  expect(archive[0]).toMatchObject({ kind: "session", text: '{"v":1,"choice":"everything"}' });
});

test("edited lock in storage is not silently accepted", async ({ page }) => {
  await startSession(page);
  await lockDecision(page, "act_now");
  await page.evaluate(() => {
    const r = JSON.parse(localStorage.getItem("aquascope3d.session.v1")!);
    r.choice = "investigate"; // tamper: change the locked choice without the lock event
    localStorage.setItem("aquascope3d.session.v1", JSON.stringify(r));
  });
  await page.reload();
  await expect(page.getByRole("main", { name: "Session recovery" })).toContainText(
    "lock event does not agree",
  );
});
