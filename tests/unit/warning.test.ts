import fs from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { sha256Hex } from "../../src/contract/sha256";
import { verifyOperatorFiles } from "../../src/contract/verify";
import type { OperatorIncident } from "../../src/domain/types";
import { StagePanel } from "../../src/player/StagePanel";
import { CORE_WARNING, warningPackage } from "./fixtures/warningPackage";
import { PKG, REGISTRY, readDir, repackOperator } from "./helpers";

const render = (incident: OperatorIncident) =>
  renderToStaticMarkup(
    createElement(StagePanel, {
      incident,
      stage: "measurement",
      onStage: () => {},
      choice: null,
      onChoose: () => {},
      onLock: () => {},
      confirming: false,
      setConfirming: () => {},
    }),
  );
const alertBlock = (html: string) =>
  /<div class="block warn" role="alert" data-testid="measurement-warning">(.*?)<\/div>/.exec(html);

describe("measurement warning (synthetic fixture with Core's warning)", () => {
  it("the fixture verifies L0–L4 and carries Core's exact warning through to the domain model", async () => {
    const before = await Promise.all(
      fs.readdirSync(`${PKG}/operator`).map(async (f) => sha256Hex(fs.readFileSync(`${PKG}/operator/${f}`))),
    );
    const fx = await warningPackage();
    const r = await verifyOperatorFiles(fx.files, fx.registry, "primary-leak");
    expect(r.ok, r.ok ? "" : r.error).toBe(true);
    if (!r.ok) return;
    const m = r.value.incident.measurement;
    expect(m.warning).toBe(CORE_WARNING);
    expect(m.consistent).toBe(false);
    expect(Math.min(...m.zScores.map(Math.abs))).toBeGreaterThan(3);
    // the build's registry does not accept the fixture, and the real package files are unchanged
    expect((await verifyOperatorFiles(fx.files, REGISTRY, "primary-leak")).ok).toBe(false);
    const after = await Promise.all(
      fs.readdirSync(`${PKG}/operator`).map(async (f) => sha256Hex(fs.readFileSync(`${PKG}/operator/${f}`))),
    );
    expect(after).toEqual(before);
  });

  it("renders the exact warning text in a distinct alert block, alongside the note", async () => {
    const fx = await warningPackage();
    const r = await verifyOperatorFiles(fx.files, fx.registry, "primary-leak");
    if (!r.ok) throw new Error(r.error);
    const html = render(r.value.incident);
    const block = alertBlock(html);
    expect(block, "warning alert block missing").not.toBeNull();
    expect(block![1]).toBe(`<b>Warning:</b> ${CORE_WARNING}`);
    expect(html).not.toContain("Core issued no warning");
    expect(html).toContain(r.value.incident.measurement.note);
    expect(html).toContain("SIMULATED READING — not a field measurement.");
  });

  it("writes the rendered fixture panel for the real-browser check (tests/e2e/p4-warning-visual.spec.ts)", async () => {
    const fx = await warningPackage();
    const r = await verifyOperatorFiles(fx.files, fx.registry, "primary-leak");
    if (!r.ok) throw new Error(r.error);
    fs.mkdirSync("test-results", { recursive: true });
    fs.writeFileSync("test-results/warning-panel.html", render(r.value.incident));
  });

  it("no warning (the real package): a plain statement, no alert, note still shown", async () => {
    const r = await verifyOperatorFiles(readDir(`${PKG}/operator`), REGISTRY, "primary-leak");
    if (!r.ok) throw new Error(r.error);
    expect(r.value.incident.measurement.warning).toBeNull();
    const html = render(r.value.incident);
    expect(alertBlock(html)).toBeNull();
    expect(html).not.toContain('role="alert"');
    expect(html).toContain("Core issued no warning for this reading.");
    expect(html).toContain(r.value.incident.measurement.note);
  });

  it("a warning cannot be silently dropped: inconsistent data without a warning (or an empty one) is rejected", async () => {
    const fail = async (mut: (m: Record<string, unknown>) => void, re: RegExp) => {
      const p = await repackOperator(readDir(`${PKG}/operator`), (s) =>
        mut(s["measurement.json"].data.measurement),
      );
      const r = await verifyOperatorFiles(p.files, p.registry, "primary-leak");
      expect(r.ok).toBe(false);
      const c = r.checks.find((x) => x.status === "fail")!;
      expect(c.id).toBe("op.meaning");
      expect(c.detail).toMatch(re);
    };
    await fail(
      (m) => (m.consistent_with_a_hypothesis = false),
      /fits neither explanation but carries no warning/,
    );
    await fail((m) => (m.warning = CORE_WARNING), /carries a warning but is marked consistent/);
    await fail(
      (m) => Object.assign(m, { consistent_with_a_hypothesis: false, warning: "  " }),
      /present but empty/,
    );
  });
});
