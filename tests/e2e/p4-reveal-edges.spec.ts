import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { HAS_REVEAL, REVEAL_DIR, lockDecision, revealFiles, startSession } from "./helpers";

/** Edge cases of the facilitator file input that can be driven behind the native dialog. */
test.describe("reveal file input edge cases", () => {
  test.skip(!HAS_REVEAL, "reveal files are local and git-ignored; not present in this checkout");
  const payloads = () =>
    revealFiles().map((f) => ({
      name: path.basename(f),
      mimeType: "application/json",
      buffer: readFileSync(f),
    }));
  const events = (page: import("@playwright/test").Page) =>
    page.evaluate(() =>
      (JSON.parse(localStorage.getItem("aquascope3d.session.v1")!).events as { type: string }[]).map(
        (e) => e.type,
      ),
    );

  test("an empty selection (what Chrome reports for a cancelled dialog) does not reveal or unlock", async ({
    page,
  }) => {
    await startSession(page);
    await lockDecision(page, "investigate");
    await page.getByLabel("Reveal files").setInputFiles([]);
    await expect(page.getByTestId("lock-badge")).toBeVisible();
    await expect(page.getByTestId("commitment-verified")).toHaveCount(0);
    await expect(page.getByTestId("reveal-failed")).toHaveCount(0);
    expect(await events(page)).toEqual(["facilitator_start", "locked"]);
    await page.getByLabel("Reveal files").setInputFiles(revealFiles());
    await expect(page.getByTestId("commitment-verified")).toBeVisible();
  });

  test("duplicate and extra files are rejected; decision stays locked", async ({ page }) => {
    await startSession(page);
    await lockDecision(page, "act_now");
    const truth = readFileSync(path.join(REVEAL_DIR, "truth.json"));
    await page
      .getByLabel("Reveal files")
      .setInputFiles([...payloads(), { name: "truth.json", mimeType: "application/json", buffer: truth }]);
    await expect(page.getByTestId("reveal-failed")).toContainText("truth.json was selected twice");
    await page
      .getByLabel("Reveal files")
      .setInputFiles([
        ...payloads(),
        { name: "notes.json", mimeType: "application/json", buffer: Buffer.from("{}") },
      ]);
    await expect(page.getByTestId("reveal-failed")).toBeVisible();
    await expect(page.getByTestId("commitment-verified")).toHaveCount(0);
    await expect(page.getByTestId("lock-badge")).toContainText("Act now");
    expect((await events(page)).filter((e) => e === "reveal_failed")).toHaveLength(2);
  });

  test("a renamed copy of a reveal file is rejected by hash", async ({ page }) => {
    await startSession(page);
    await lockDecision(page, "abstain");
    const files = revealFiles().map((f) => ({
      name: path.basename(f),
      mimeType: "application/json",
      buffer:
        path.basename(f) === "evaluation.json"
          ? readFileSync(path.join(REVEAL_DIR, "truth.json"))
          : readFileSync(f),
    }));
    await page.getByLabel("Reveal files").setInputFiles(files);
    await expect(page.getByTestId("reveal-failed")).toContainText("evaluation.json");
  });

  test("reload after a successful reveal returns to LOCKED; reveal and receipt work again", async ({
    page,
  }) => {
    await startSession(page);
    await lockDecision(page, "investigate");
    await page.getByLabel("Reveal files").setInputFiles(revealFiles());
    await expect(page.getByTestId("commitment-verified")).toBeVisible();
    await page.reload();
    await expect(page.getByTestId("lock-badge")).toContainText("Investigate, then act");
    await expect(page.getByTestId("commitment-verified")).toHaveCount(0);
    await expect(page.locator('[data-visibility="simulator_truth"]')).toHaveCount(0);
    await page.getByLabel("Reveal files").setInputFiles(revealFiles());
    await expect(page.getByTestId("commitment-verified")).toBeVisible();
    await page.getByRole("button", { name: "Create Trust Receipt" }).click();
    await expect(page.getByTestId("receipt-sha")).toHaveText(/^[0-9a-f]{64}$/);
    expect(await events(page)).toEqual([
      "facilitator_start",
      "locked",
      "reveal_verified",
      "restored",
      "reveal_verified",
      "receipt_created",
    ]);
  });
});
