import { expect, test } from "@playwright/test";
import { execSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";

/** Core's exact warning text (aquascope/investigation.py); duplicated here on purpose so the check is independent. */
const CORE_WARNING =
  "Reading is more than 3 sigma from BOTH predictions: neither leading explanation fits; treat the diagnosis as unresolved and consider lower-ranked hypotheses.";

test.beforeAll(() => {
  // renders the synthetic warning fixture's measurement panel (React SSR) into test-results/warning-panel.html
  execSync('npx vitest run tests/unit/warning.test.ts -t "writes the rendered fixture panel"', {
    stdio: "pipe",
  });
});

test("measurement warning renders verbatim and is visually distinct (synthetic fixture, production CSS, real Chrome)", async ({
  page,
}) => {
  const panel = readFileSync("test-results/warning-panel.html", "utf8");
  const css = readdirSync("dist/assets").find((f) => f.endsWith(".css"))!;
  await page.setContent(
    `<style>${readFileSync(`dist/assets/${css}`, "utf8")}</style><div style="width:400px">${panel}</div>`,
  );
  const warn = page.getByRole("alert");
  await expect(warn).toHaveText(`Warning: ${CORE_WARNING}`);
  await expect(warn).toBeVisible();
  const style = (sel: string) =>
    page.locator(sel).evaluate((el) => {
      const s = getComputedStyle(el);
      return { border: s.borderLeftColor, bg: s.backgroundColor };
    });
  const w = await style('[data-testid="measurement-warning"]');
  const n = await style('[data-testid="measurement-note"]');
  expect(w.border).toBe("rgb(217, 180, 72)"); // --warn
  expect(w.border).not.toBe(n.border);
  expect(w.bg).not.toBe(n.bg);
  await page.screenshot({ path: "test-results/warning-fixture.png" });
});
