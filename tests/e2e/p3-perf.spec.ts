import { expect, test } from "@playwright/test";

type Perf = {
  renderer: string;
  measure(n: number): Promise<{ medianMs: number; p95Ms: number; drawCalls: number; triangles: number }>;
};

// Budget: full re-render of the scene (GPU-synchronised with gl.finish) within one 60 Hz frame at the 95th percentile.
test("scene renders within a 60 Hz frame budget", async ({ page }, info) => {
  await page.goto("/");
  await expect(page.locator(".scene-label").first()).toBeVisible();
  const r = await page.evaluate(async () => {
    const p = (window as unknown as { __AQ3D_PERF__: Perf }).__AQ3D_PERF__;
    return { renderer: p.renderer, ...(await p.measure(240)) };
  });
  info.annotations.push({ type: "perf", description: JSON.stringify(r) });
  console.log("PERF", JSON.stringify(r));
  expect(r.p95Ms).toBeLessThan(16.7);
});
