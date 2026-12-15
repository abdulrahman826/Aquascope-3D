/* global window */
// Live-journey performance on real hardware: node scripts/perf-live.mjs <high|low> <out.json> [rounds]
// high = discrete GPU (--force_high_performance_gpu), low = integrated (--force_low_power_gpu). Headed Chrome, 1600x900,
// real vsync. Needs `npm run preview` (:4173) and AquaScope Main running behind its /api proxy.
// Measures: twin load; frame rate and GPU counters on the home view (Main's nominal water) and in a live session after
// the reveal (true network + leak); Main's response times per stage; GPU objects and JS heap across repeated sessions.
import { chromium } from "@playwright/test";
import { writeFileSync } from "node:fs";

const gpu = process.argv[2] ?? "high";
const outFile = process.argv[3] ?? `docs/perf/live-${gpu}.json`;
const rounds = Number(process.argv[4] ?? 6);
const key = process.env.AQUASCOPE_REVEAL_KEY ?? "";
const browser = await chromium.launch({
  channel: "chrome",
  headless: false,
  args: [
    gpu === "high" ? "--force_high_performance_gpu" : "--force_low_power_gpu",
    "--enable-precise-memory-info",
    "--js-flags=--expose-gc",
  ],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on(
  "console",
  (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && errors.push(m.text()),
);
await page.addInitScript(() => localStorage.setItem("aquascope3d.onboarded.v1", "1"));
await page.addInitScript(() => localStorage.setItem("aquascope3d.motion", "on"));
// heap after a forced garbage collection, so growth means retained memory, not collection timing
const heap = () =>
  page.evaluate(() => {
    window.gc?.();
    return (performance.memory?.usedJSHeapSize ?? 0) / 1048576;
  });
const info = () => page.evaluate(() => window.__AQ3D_PERF__.info());
const fps = () => page.evaluate(() => window.__AQ3D_PERF__.fps(6000));
const timed = async (f) => {
  const t = Date.now();
  await f();
  return (Date.now() - t) / 1000;
};

const out = { gpu, rounds };
const t0 = Date.now();
await page.goto("http://localhost:4173/#/");
await page.waitForFunction(() => window.__AQ3D_PERF__?.info, null, { timeout: 60000 });
await page.getByTestId("network-canvas").waitFor();
out.loadMs = Date.now() - t0;
out.renderer = await page.evaluate(() => window.__AQ3D_PERF__.renderer);
await page.waitForTimeout(2500);
await page.getByTestId("twin-play").click();
out.home = { fps: await fps(), info: await info(), heapMB: await heap() };
await page.getByTestId("twin-play").click();

async function journey(pipe, reveal) {
  const st = {};
  const ex = page.locator(".twin-explorer");
  if (!(await ex.evaluate((e) => e.open))) await ex.locator("summary").click();
  await ex.getByRole("button", { name: `Pipe ${pipe}`, exact: true }).click();
  await page.getByTestId("introduce-leak-open").click();
  await page.getByTestId("introduce-leak").getByRole("radio", { name: /Large/ }).check();
  st.simulate_s = await timed(async () => {
    await page.getByTestId("leak-run").click();
    await page.getByTestId("live-investigate").waitFor({ timeout: 60000 });
  });
  st.investigate_s = await timed(async () => {
    await page.getByTestId("live-investigate").click();
    await page.getByTestId("live-decision").waitFor({ timeout: 120000 });
  });
  st.decision = await page.getByTestId("live-decision").getAttribute("data-kind");
  st.decide_s = await timed(async () => {
    const a = page.locator("[data-testid^=approve-]").first();
    if (await a.count()) {
      await a.click();
      await page.getByTestId("confirm-approve").click();
    } else await page.getByTestId("live-abstain").click();
    await page.getByTestId("live-outcome").waitFor({ timeout: 120000 });
  });
  if (reveal && key) {
    st.reveal_s = await timed(async () => {
      await page.getByLabel("Facilitator key").fill(key);
      await page.getByTestId("live-reveal-go").click();
      await page.getByTestId("live-truth").waitFor({ timeout: 30000 });
    });
    await page.getByTestId("twin-time").fill("140");
    await page.getByTestId("twin-play").click();
    st.revealed = { fps: await fps(), info: await info() };
    await page.getByTestId("twin-play").click();
  }
  await page.getByTestId("live-reset").click();
  await page.getByTestId("live-panel").waitFor({ state: "detached" });
  st.after = { info: await info(), heapMB: await heap() };
  return st;
}
out.sessions = [];
const pipes = ["121", "22", "12", "113", "31", "10", "111", "122"];
for (let i = 0; i < rounds; i++) out.sessions.push(await journey(pipes[i % pipes.length], i === 0));
out.errors = errors;
writeFileSync(outFile, JSON.stringify(out, null, 1) + "\n");
const s = out.sessions;
console.log(
  JSON.stringify(
    {
      gpu,
      renderer: out.renderer,
      loadMs: out.loadMs,
      homeFps: out.home.fps,
      homeInfo: out.home.info,
      revealed: s[0]?.revealed,
      stages: s.map((x) => [x.simulate_s, x.investigate_s, x.decide_s, x.decision]),
      geometries: s.map((x) => x.after.info.geometries),
      textures: s.map((x) => x.after.info.textures),
      heapMB: [out.home.heapMB, ...s.map((x) => +x.after.heapMB.toFixed(1))],
      errors,
    },
    null,
    1,
  ),
);
await browser.close();
