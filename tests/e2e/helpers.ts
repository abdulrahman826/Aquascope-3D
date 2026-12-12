import { expect, type Locator, type Page } from "@playwright/test";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

export const PKG_ID = "incident-b";
export const REVEAL_DIR = path.resolve("packages/incident-b/reveal");
export const OPERATOR_DIR = path.resolve("packages/incident-b/operator");
export const HAS_REVEAL = existsSync(REVEAL_DIR);
export const revealFiles = () => readdirSync(REVEAL_DIR).map((f) => path.join(REVEAL_DIR, f));

/** Fresh browser context → facilitator start screen → new session. */
export async function startSession(page: Page) {
  await page.goto("/#/exercise");
  await expect(page.getByRole("main", { name: "Facilitator start" })).toBeVisible();
  await page.getByLabel("Confirmation phrase").fill(`RESET ${PKG_ID}`);
  await page.getByRole("button", { name: "Start new session" }).click();
  await expect(page.getByRole("navigation", { name: "Investigation stages" })).toBeVisible();
  await expect(page.locator(".scene-label").first()).toBeVisible();
}

export async function lockDecision(page: Page, choice: "act_now" | "investigate" | "abstain") {
  await page.getByRole("button", { name: /5 Decision/ }).click();
  await page.locator(`[data-choice="${choice}"]`).click();
  await page.getByRole("button", { name: "Lock decision" }).click();
  await page.getByRole("button", { name: "Confirm lock" }).click();
  await expect(page.getByTestId("lock-badge")).toBeVisible();
}

/** Press Tab until the locator has focus (keyboard-only navigation). */
export async function tabTo(page: Page, target: Locator, max = 300) {
  for (let i = 0; i < max; i++) {
    if (await target.evaluate((el) => el === document.activeElement)) return;
    await page.keyboard.press("Tab");
  }
  throw new Error(`could not reach ${target} with Tab`);
}
