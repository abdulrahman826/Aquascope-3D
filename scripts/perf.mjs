/* global window, document */
// Performance probe on real hardware: node scripts/perf.mjs <high|low> [label]
// high = discrete GPU (Chrome --force_high_performance_gpu), low = integrated (--force_low_power_gpu).
// Needs `npm run preview` on :4173. Headed window (real vsync, real GPU), viewport 1600x900.
import { chromium } from "@playwright/test";
import { writeFileSync, mkdirSync } from "node:fs";

const gpu = process.argv[2] ?? "high";
const label = process.argv[3] ?? "run";
const quality = process.argv[4]; // optional quality profile to set before measuring
const motion = process.argv[5]; // optional: "off" to measure without animation
const browser = await chromium.launch({
  channel: "chrome",
  headless: false,
  args: [
    gpu === "high" ? "--force_high_performance_gpu" : "--force_low_power_gpu",
    "--disable-gpu-vsync=false",
  ],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
if (motion) await page.addInitScript((m) => localStorage.setItem("aquascope3d.motion", m), motion);
if (quality) await page.addInitScript((q) => localStorage.setItem("aquascope3d.quality", q), quality);
await page.addInitScript(() => localStorage.setItem("aquascope3d.onboarded.v1", "1"));

const probe = () => page.waitForFunction(() => window.__AQ3D_PERF__?.run, null, { timeout: 30000 });
const t0 = Date.now();
await page.goto("http://localhost:4173/#/command");
await probe();
await page.waitForLoadState("networkidle");
const loadMs = Date.now() - t0;
await page.waitForTimeout(1500);
const out = { gpu, label, quality: quality ?? "default", motion: motion ?? "system", loadMs };
out.renderer = await page.evaluate(() => window.__AQ3D_PERF__.renderer);
out.idle = await page.evaluate(async () => {
  // demand rendering: count frames actually rendered by three while nothing changes
  const p = window.__AQ3D_PERF__;
  const before = p.info().frame ?? null;
  await new Promise((r) => setTimeout(r, 3000));
  return { before, after: p.info().frame ?? null };
});
out.reference = await page.evaluate(async () => ({
  run: await window.__AQ3D_PERF__.run(6000),
  gpu: await window.__AQ3D_PERF__.measure(240),
  info: window.__AQ3D_PERF__.info(),
}));
out.heapStartMB = await page.evaluate(() => performance.memory?.usedJSHeapSize / 1048576);

// the 3D twin (home): terrain, buildings, shadows, Core's normal-network water moving in every pipe
const live = () =>
  page.evaluate(async () => {
    const p = window.__AQ3D_PERF__;
    const c = document.querySelector("[data-testid=network-canvas]").dataset;
    const f0 = p.info().frame;
    const fps = await p.fps(6000);
    return {
      fps,
      renderedFrames: p.info().frame - f0,
      movingPipes: c.movingPipes,
      leaks: c.leaks,
      view: c.view,
      degraded: c.degraded,
      info: p.info(),
    };
  });
await page.goto("http://localhost:4173/#/twin");
await probe();
await page.waitForTimeout(2500);
out.twin = { live: await live() };
out.twin.orbit = await page.evaluate(() => window.__AQ3D_PERF__.run(6000));
out.twin.gpu = await page.evaluate(() => window.__AQ3D_PERF__.measure(240));
for (const v of ["Underground", "X-ray"]) {
  await page.getByRole("group", { name: "View" }).getByRole("button", { name: v }).click();
  await page.waitForTimeout(800);
  out.twin[v.toLowerCase()] = await live();
}
await page.getByRole("group", { name: "View" }).getByRole("button", { name: "Infrastructure" }).click();

// scenario with flow (remediation view) and repeated scenario navigation for memory growth
const keys = [
  "abrupt-leak-22-medium",
  "abrupt-leak-112-high",
  "pump-disturbance-9-medium",
  "sensor-drift-11-medium",
  "normal-net-none-86",
];
const tNav = [];
const heap = async () =>
  page.evaluate(() => {
    window.gc?.();
    return performance.memory?.usedJSHeapSize / 1048576;
  });
out.rounds = [];
for (let round = 0; round < Number(process.env.ROUNDS ?? 3); round++) {
  for (const k of keys) {
    const s = Date.now();
    await page.goto("http://localhost:4173/#/lab");
    const b = page.getByRole("button", { name: `Load ${k}`, exact: true });
    if (!(await b.count())) continue;
    await b.click();
    await page.goto("http://localhost:4173/#/command");
    await probe();
    tNav.push(Date.now() - s);
  }
  await page.waitForTimeout(800);
  out.rounds.push({ heapMB: await heap(), info: await page.evaluate(() => window.__AQ3D_PERF__.info()) });
}
await page.waitForTimeout(1000);
out.navigation = {
  count: tNav.length,
  medianMs: tNav.sort((a, b) => a - b)[tNav.length >> 1],
  heapEndMB: await page.evaluate(() => performance.memory?.usedJSHeapSize / 1048576),
  info: await page.evaluate(() => window.__AQ3D_PERF__.info()),
};
out.scenario = await page.evaluate(async () => ({
  run: await window.__AQ3D_PERF__.run(6000),
  info: window.__AQ3D_PERF__.info(),
}));
// animated scene: water moving (flow meters) and a leak (truth shown), the app's own render loop
await page.goto("http://localhost:4173/#/lab");
await page.getByRole("button", { name: "Load abrupt-leak-22-medium", exact: true }).click();
await page.goto("http://localhost:4173/#/command");
await probe();
await page.getByLabel(/Show the injected fault/).check();
// every pipe flowing from Core's fault simulation, and the leak (after its onset)
await page.getByRole("button", { name: "Go to the last sample" }).click();
await page.waitForTimeout(800);
const animated = () =>
  page.evaluate(async () => {
    const p = window.__AQ3D_PERF__;
    const f0 = p.info().frame;
    const fps = await p.fps(6000);
    return {
      animating: document.querySelector("[data-testid=network-canvas]").dataset.animating,
      fps,
      renderedFrames: p.info().frame - f0,
      movingPipes: document.querySelector("[data-testid=network-canvas]").dataset.movingPipes,
      leaks: document.querySelector("[data-testid=network-canvas]").dataset.leaks,
      info: p.info(),
    };
  });
out.animated = await animated();
for (const v of ["Underground", "X-ray"]) {
  await page.getByRole("button", { name: v, exact: true }).click();
  await page.waitForTimeout(800);
  out[`animated_${v.toLowerCase()}`] = await animated();
}
// the twin with a leak shown: every pipe from Core's fault simulation plus the leak effect
await page.goto("http://localhost:4173/#/twin");
await probe();
const reveal = page.getByRole("button", { name: "Show the injected fault" });
if (await reveal.count()) await reveal.click(); // already shown if the Command Centre step revealed it
await page.getByTestId("twin-time").fill("140");
await page.waitForTimeout(1200);
out.twin.leak = await live();
out.errors = errors;
mkdirSync("docs/perf", { recursive: true });
writeFileSync(`docs/perf/${label}-${gpu}.json`, JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 1));
await browser.close();
