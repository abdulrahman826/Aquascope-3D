import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { loadLibraryScenario, loadManifest, type LibraryManifest } from "../../src/scenario/loadScenario";
import { verificationStatus } from "../../src/scenario/remediation";

/* The Scenario Library: AquaScope Main's contract 2.0 packages, verified by the app's own operator and reveal checks. */
const ROOT = fs.readFileSync("library/ROOT.txt", "utf8").trim();
const file = (u: string) =>
  fs.existsSync(u) ? new Response(fs.readFileSync(u)) : new Response("missing", { status: 404 });

describe("Scenario Library", async () => {
  const m: LibraryManifest = await loadManifest(ROOT, async (u) => file(u));

  it("manifest matches the embedded root, ~98 scenarios from Main, every category present", () => {
    expect(m.scenarios.length).toBeGreaterThanOrEqual(85);
    expect(m.hydraulic_model).toBe("aquascope-hyd-2");
    for (const c of ["normal", "straightforward", "ambiguous", "difficult", "abstention"])
      expect(
        m.scenarios.some((s) => s.category === c),
        c,
      ).toBe(true);
    expect(new Set(m.scenarios.map((s) => s.key)).size).toBe(m.scenarios.length);
    expect(m.capabilities.valid_locations.abrupt_leak).not.toContain("110");
  });

  it("rejects a manifest that is not the embedded one", async () => {
    await expect(loadManifest("0".repeat(64), async (u) => file(u))).rejects.toThrow(
      /not the one built into/,
    );
  });

  it("every scenario verifies (operator L0–L4, reveal L5) and normalises with the app's own loader", async () => {
    for (const e of m.scenarios) {
      const s = await loadLibraryScenario(m, e.key, async (u) => file(u)).catch((err: Error) => {
        throw new Error(`${e.key}: ${err.message}`);
      });
      expect(s.spec.seed).toBeGreaterThanOrEqual(8_000_001);
      expect(s.classification).toBe("demonstration");
      expect(s.checks.every((c) => c.status === "pass")).toBe(true);
      // 72 h scenario timeline: 145 samples, 144 detector scores, never padded
      expect(s.incident.time_s.length).toBe(145);
      expect(s.incident.diagnosis.detector.score.v.length).toBe(144);
      expect(s.nominal.kind).toBe("model_output");
      expect(s.truthState.kind).toBe("simulator_truth");
      // 96 h remediation runs stay on their own axis; derived leak links never appear as network flows
      for (const r of s.remediation.values()) {
        if (!r.series) continue;
        expect(r.series.time_h[0]).toBe(48);
        expect(r.series.time_h.at(-1)).toBe(96);
        for (const ref of r.series.flow.keys()) expect(ref.startsWith("link:leak_pipe")).toBe(false);
        if (s.spec.event_class.endsWith("_leak")) expect(r.series.derived.length).toBeGreaterThan(0);
      }
    }
  }, 180_000);

  it("a single changed byte in a section is rejected", async () => {
    const e = m.scenarios[0]!;
    const tamper = async (u: string) => {
      if (!u.endsWith("/operator/observed.json")) return file(u);
      const b = new Uint8Array(fs.readFileSync(u));
      b[b.length - 3] = b[b.length - 3] === 0x31 ? 0x32 : 0x31;
      return new Response(b);
    };
    await expect(loadLibraryScenario(m, e.key, tamper)).rejects.toThrow(/hash|SHA-256|canonical|match/i);
  });

  it("a reveal from another scenario is rejected (commitment)", async () => {
    const [a, b] = [m.scenarios[0]!, m.scenarios[1]!];
    const swap = async (u: string) => file(u.replace(`/${a.key}/reveal/`, `/${b.key}/reveal/`));
    await expect(loadLibraryScenario(m, a.key, swap)).rejects.toThrow(/commit/);
  });

  it("final status comes only from Main's outcome", async () => {
    const e = m.scenarios.find((s) => s.event_class === "abrupt_leak" && s.decision === "act_now")!;
    const s = await loadLibraryScenario(m, e.key, async (u) => file(u));
    expect(verificationStatus(s.remediation.get(`isolate_pipe:${e.location}`)!).status).toBe("resolved");
    expect(verificationStatus(s.remediation.get("none:None")!).status).toBe("not_resolved");
    expect(verificationStatus(null).status).toBe("unavailable");
    const sensor = m.scenarios.find((x) => x.event_class === "sensor_bias")!;
    const t = await loadLibraryScenario(m, sensor.key, async (u) => file(u));
    // sensor faults have no hydraulic effect: Main's resolved is null → never shown as resolved
    expect(verificationStatus(t.remediation.get("none:None")!).status).toBe("unavailable");
  });
});
