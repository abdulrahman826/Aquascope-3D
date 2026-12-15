import { expect, test, type Page } from "@playwright/test";
import { health, mainGet, MAIN_URL, REVEAL_KEY, startMain, stopMain } from "./main";

/* REAL AquaScope Main + REAL AquaScope 3D (production build) in real Chrome. Every check that shows a Main result
 * compares the UI with what Main itself returns for the same session (read directly from Main with the session token). */

type Handle = { id: string; token: string; instanceId: string };
const handle = (page: Page) =>
  page.evaluate(
    () => JSON.parse(sessionStorage.getItem("aquascope3d.live.v1") ?? "null")?.handle as Handle | null,
  );
const fileOf = async (h: Handle, route: string, name: string) => {
  const r = await mainGet(`/api/live/sessions/${h.id}/${route}`, h.token);
  return JSON.parse((r.json.files as Record<string, string>)[name]!);
};
const errors: string[] = [];
const watch = (page: Page) => {
  page.on("console", (m) => {
    // the browser logs failed requests itself; the app's own handling of them is what these tests check
    if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(String(e)));
};

async function introduceLeak(page: Page, pipe: string, size: "Small" | "Medium" | "Large") {
  await page.goto("/#/");
  const ex = page.locator(".twin-explorer");
  if (!(await ex.evaluate((e) => (e as HTMLDetailsElement).open))) await ex.locator("summary").click();
  await ex.getByRole("button", { name: `Pipe ${pipe}`, exact: true }).click();
  await page.getByTestId("introduce-leak-open").click();
  const d = page.getByTestId("introduce-leak");
  await expect(d).toHaveAttribute("data-phase", "ready");
  await d.getByRole("radio", { name: new RegExp(size) }).check();
  await d.getByTestId("leak-run").click();
  await expect(page.getByTestId("live-investigate")).toBeVisible({ timeout: 60_000 });
}

test.beforeAll(async () => {
  await startMain();
});
test.afterAll(async () => {
  await stopMain();
});
test.beforeEach(async ({ page }) => {
  errors.length = 0;
  watch(page);
  await page.addInitScript(() => localStorage.setItem("aquascope3d.onboarded.v1", "1"));
});

test("leak journey: Main simulates, the operator investigates and decides, the outcome and the truth are Main's", async ({
  page,
}) => {
  await introduceLeak(page, "121", "Large");
  const h = (await handle(page))!;
  // before the reveal the operator sees instruments and Main's NORMAL-network model; no leak is drawn, ever
  await expect(page.getByTestId("twin-status")).toContainText("fault hidden from the operator");
  await expect(page.getByTestId("water-source")).toContainText("NORMAL network");
  await page.getByTestId("twin-time").fill("144");
  await expect(page.getByTestId("network-canvas")).toHaveAttribute("data-leaks", "0");
  await expect(page.getByTestId("author-note")).toContainText("leak on pipe 121");

  await page.getByTestId("live-investigate").click();
  const decision = page.getByTestId("live-decision");
  await expect(decision).toBeVisible({ timeout: 120_000 });
  const dec = (await fileOf(h, "operator", "decisions.json")).data;
  await expect(decision).toHaveAttribute("data-kind", dec.decision.kind); // Main's decision, unchanged
  await expect(page.getByTestId("live-diagnosis")).toHaveAttribute("data-status", dec.diagnosis.status);
  await expect(page.getByTestId("live-gate")).toHaveAttribute("data-status", dec.confirmation.status);

  // decide: approve what Main allows; if its gate allows nothing, record an operator confirmation of Main's own
  // leading location first (an explicit, named assertion), then approve
  if ((await page.locator("[data-testid^=approve-]").count()) === 0) {
    const loc = dec.diagnosis.hypotheses[0].candidate_locations[0] as string;
    await page.getByTestId("live-opconfirm-toggle").click();
    await page
      .getByLabel("Fault to confirm")
      .selectOption(`${dec.diagnosis.hypotheses[0].event_class}@${loc}`);
    await page.getByLabel("Operator id").fill("joint-test-operator");
    await page.getByLabel("Note").fill("confirmed by the joint test");
    await page.getByRole("button", { name: "Record confirmation" }).click();
    await expect(page.getByTestId("live-gate")).toHaveAttribute("data-status", "OPERATOR_CONFIRMED", {
      timeout: 60_000,
    });
  }
  const approve = page.locator("[data-testid^=approve-]").first();
  if (await approve.count()) {
    await approve.click();
    await page.getByTestId("confirm-approve").click();
  } else await page.getByTestId("live-abstain").click();
  const outcome = page.getByTestId("live-outcome");
  await expect(outcome).toBeVisible({ timeout: 120_000 });
  const main = await mainGet(`/api/live/sessions/${h.id}/outcome`, h.token);
  await expect(outcome).toHaveAttribute("data-verdict", String(main.json.verdict));
  await expect(outcome).toContainText(String(main.json.summary));

  // the 24 h after the decision, then the reveal (facilitator key checked by Main)
  await page.getByTestId("live-show-after").click();
  await expect(page.getByRole("group", { name: "After the decision" })).toBeVisible();
  await page.getByLabel("Facilitator key").fill("wrong-key-wrong-key");
  await page.getByTestId("live-reveal-go").click();
  await expect(page.getByTestId("live-reveal-error")).toContainText("facilitator reveal key");
  await page.getByLabel("Facilitator key").fill(REVEAL_KEY);
  await page.getByTestId("live-reveal-go").click();
  const truth = page.getByTestId("live-truth");
  await expect(truth).toBeVisible({ timeout: 30_000 });
  await expect(truth).toContainText("at 121");
  // after the reveal the true network is drawn: the leak appears only from Main's onset
  const gt = (
    await (
      await fetch(`${MAIN_URL}/api/live/sessions/${h.id}/reveal`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${h.token}`,
          "content-type": "application/json",
          "x-aquascope-reveal-key": REVEAL_KEY,
        },
        body: "{}",
      })
    ).json()
  ).files["truth.json"];
  const start = JSON.parse(gt).data.ground_truth.start_time as number;
  const onsetIdx = Math.round(start / 1800);
  await page.getByTestId("twin-time").fill(String(onsetIdx - 2));
  await expect(page.getByTestId("network-canvas")).toHaveAttribute("data-leaks", "0");
  await page.getByTestId("twin-time").fill(String(onsetIdx + 2));
  await expect(page.getByTestId("network-canvas")).toHaveAttribute("data-leaks", "1");
  await expect(page.getByTestId("water-source")).toContainText("true network");

  // replay and reset: reset deletes the session on Main
  await page.getByTestId("live-replay").click();
  await expect(page.getByTestId("twin-clock")).toHaveAttribute("data-sample", "1");
  await page.getByTestId("live-reset").click();
  await expect(page.getByTestId("live-panel")).toHaveCount(0);
  expect((await mainGet(`/api/live/sessions/${h.id}`, h.token)).status).toBe(404);
  expect(errors).toEqual([]);
});

test("fault-free baseline: Main's own decision, shown as Main gives it, and an honest 'no action' outcome", async ({
  page,
}) => {
  await page.goto("/#/lab");
  await page.getByRole("radio", { name: /Live on AquaScope Main/ }).check();
  await page.getByLabel("Fault type", { exact: true }).selectOption("normal");
  await page.getByRole("button", { name: "Run live on AquaScope Main" }).click();
  await expect(page.getByTestId("live-investigate")).toBeVisible({ timeout: 60_000 });
  const h = (await handle(page))!;
  await page.getByTestId("live-investigate").click();
  await expect(page.getByTestId("live-decision")).toBeVisible({ timeout: 120_000 });
  const dec = (await fileOf(h, "operator", "decisions.json")).data;
  await expect(page.getByTestId("live-decision")).toHaveAttribute("data-kind", dec.decision.kind);
  await page.getByTestId("live-abstain").click();
  await expect(page.getByTestId("live-outcome")).toHaveAttribute("data-verdict", "no_action", {
    timeout: 120_000,
  });
  expect(errors).toEqual([]);
});

test("refresh resumes the session from Main; Main stopping and restarting is reported, never papered over", async ({
  page,
}) => {
  await introduceLeak(page, "31", "Medium");
  await page.reload();
  await expect(page.getByTestId("live-investigate")).toBeVisible({ timeout: 30_000 }); // resumed from Main
  const before = await health();
  await stopMain();
  await page.getByTestId("live-investigate").click();
  await expect(page.getByTestId("live-error")).toHaveAttribute("data-kind", "unavailable");
  await expect(page.getByTestId("live-findings")).toHaveCount(0); // nothing invented
  const after = await startMain();
  expect(after).not.toBe(before!.instance_id);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByTestId("live-error")).toHaveAttribute("data-kind", /restarted|expired/);
  await page.getByRole("button", { name: "Start over" }).click();
  await expect(page.getByTestId("live-panel")).toHaveCount(0);
});

test("Main unavailable at the start: Introduce leak says so and offers only Main's recorded run", async ({
  page,
}) => {
  await stopMain();
  try {
    await page.goto("/#/");
    const ex = page.locator(".twin-explorer");
    await ex.locator("summary").click();
    await ex.getByRole("button", { name: "Pipe 22", exact: true }).click();
    await page.getByTestId("introduce-leak-open").click();
    const d = page.getByTestId("introduce-leak");
    await expect(d).toHaveAttribute("data-phase", "unavailable");
    await expect(d.getByTestId("leak-run")).toHaveCount(0);
    await expect(d.getByRole("button", { name: "Load Main's pre-generated run" })).toBeVisible();
  } finally {
    await startMain();
  }
});

test("invalid requests are refused by Main with its own message; nothing is simulated", async ({
  request,
}) => {
  const ready0 = (await (await request.get("/api/live/ready")).json()).capacity.sessions as number;
  for (const body of [
    { event_class: "abrupt_leak", location: "110" },
    { event_class: "abrupt_leak", severity: 3 },
    { event_class: "abrupt_leak", seed: 108 },
    { event_class: "abrupt_leak", location: "31", extra: true },
  ]) {
    const r = await request.post("/api/live/sessions", { data: body });
    expect(r.status()).toBe(422);
    expect((await r.json()).error.code).toBe("invalid_request");
  }
  const r = await request.post("/api/live/sessions", {
    data: JSON.stringify({ event_class: "normal" }),
    headers: { "content-type": "text/plain" },
  });
  expect(r.status()).toBe(415);
  expect((await (await request.get("/api/live/ready")).json()).capacity.sessions).toBe(ready0);
});

test("repeated runs and resets stay stable: no errors, every session cleaned up on Main, bounded memory", async ({
  page,
}) => {
  const heap: number[] = [];
  for (const [i, pipe] of ["12", "22", "113", "10", "122"].entries()) {
    await introduceLeak(page, pipe, i % 2 ? "Small" : "Large");
    await page.getByTestId("live-reset").click();
    await expect(page.getByTestId("live-panel")).toHaveCount(0);
    heap.push(
      await page.evaluate(
        () => (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0,
      ),
    );
  }
  const ready = await (await fetch(`${MAIN_URL}/api/live/ready`)).json();
  expect(ready.capacity.sessions).toBe(0);
  expect(ready.capacity.running_jobs).toBe(0);
  if (heap[0]! > 0) expect(heap.at(-1)!).toBeLessThan(heap[0]! * 2);
  expect(errors).toEqual([]);
});
