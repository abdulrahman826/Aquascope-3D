import { expect, test } from "@playwright/test";

type Probe = { names: string[]; calls: number; tris: number; ready: boolean };
const probe = async (page: import("@playwright/test").Page, qs: string): Promise<Probe> => {
  await page.goto(`/tests/harness/index.html?${qs}`);
  await page.waitForFunction(
    () => (window as unknown as { __probe?: { ready: boolean } }).__probe?.ready === true,
    undefined,
    { timeout: 30_000 },
  );
  await page.waitForTimeout(400);
  return page.evaluate(() => (window as unknown as { __probe: Probe }).__probe);
};
const nonBlank = async (page: import("@playwright/test").Page) => {
  const buf = await page.locator("canvas").screenshot();
  return buf.length > 6000;
};

for (const t of ["longitudinal_crack", "transverse_crack"]) {
  test(`${t}: crack band is drawn, no opening, no suspicion ring`, async ({ page }, info) => {
    const p = await probe(page, `type=${t}`);
    expect(p.names).toContain("damage-crack");
    expect(p.names).not.toContain("damage-opening");
    expect(p.names).not.toContain("damage-suspected-ring");
    expect(await nonBlank(page)).toBe(true);
    await page.locator("canvas").screenshot({ path: info.outputPath(`${t}.png`) });
    expect(p.calls).toBeLessThan(30);
  });
}
for (const t of ["burst", "unclassified"]) {
  test(`${t}: an opening is drawn`, async ({ page }, info) => {
    const p = await probe(page, `type=${t}`);
    expect(p.names).toContain("damage-opening");
    expect(p.names).not.toContain("damage-crack");
    await page.locator("canvas").screenshot({ path: info.outputPath(`${t}.png`) });
  });
}
test("suspected: only the amber ring, never crack geometry", async ({ page }, info) => {
  const p = await probe(page, "type=burst&mode=suspected");
  expect(p.names).toContain("damage-suspected-ring");
  expect(p.names).not.toContain("damage-crack");
  expect(p.names).not.toContain("damage-opening");
  await page.locator("canvas").screenshot({ path: info.outputPath("suspected.png") });
});
test("normal pipe: no damage objects at all", async ({ page }) => {
  const p = await probe(page, "mode=none");
  expect(p.names.filter((n) => n.startsWith("damage-"))).toEqual([]);
  expect(p.tris).toBeLessThan(20000);
});
