import { expect, test } from "@playwright/test";

test("app shell loads and shows build identity", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("AquaScope 3D").first()).toBeVisible();
  await expect(page.locator(".build")).toContainText("build ");
});

test("reveal URLs and unknown paths return 404 on the production preview", async ({ request }) => {
  for (const u of [
    "/packages/primary-leak/reveal/manifest.core.json",
    "/packages/primary-leak/reveal/truth.json",
    "/private/x.json",
    "/nope",
  ]) {
    expect((await request.get(u)).status(), u).toBe(404);
  }
});
