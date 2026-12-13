import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { sha256Hex } from "../../src/contract/sha256";
import { loadManifest, verifyScenarioBytes, type LibraryManifest } from "../../src/scenario/loadScenario";
import { verificationStatus } from "../../src/scenario/remediation";

const ROOT = fs.readFileSync("library/ROOT.txt", "utf8").trim();
const file = (u: string) => new Response(fs.readFileSync(u));
const bytes = (f: string) => new Uint8Array(fs.readFileSync(`library/${f}`));

describe("Scenario Library", async () => {
  const m: LibraryManifest = await loadManifest(ROOT, async (u) => file(u));

  it("manifest matches the embedded root, ~90 scenarios, every category present", () => {
    expect(m.scenarios.length).toBeGreaterThanOrEqual(85);
    for (const c of ["normal", "straightforward", "ambiguous", "difficult", "abstention"])
      expect(
        m.scenarios.some((s) => s.category === c),
        c,
      ).toBe(true);
    expect(new Set(m.scenarios.map((s) => s.key)).size).toBe(m.scenarios.length);
  });

  it("rejects a manifest that is not the embedded one", async () => {
    await expect(loadManifest("0".repeat(64), async (u) => file(u))).rejects.toThrow(
      /not the one built into/,
    );
  });

  it("every scenario verifies and normalises with the app's own loader", async () => {
    for (const e of m.scenarios) {
      const s = await verifyScenarioBytes(bytes(e.file), "library", e).catch((err: Error) => {
        throw new Error(`${e.key}: ${err.message}`);
      });
      expect(s.spec.seed).toBeGreaterThanOrEqual(8_000_001);
      expect(s.classification).toBe("demonstration");
      // 72 h scenario timeline: 145 samples, 144 detector scores, never padded
      expect(s.incident.time_s.length).toBe(145);
      expect(s.incident.diagnosis.detector.score.v.length).toBe(144);
      // 96 h remediation runs stay on their own axis; derived leak links never appear as network flows
      for (const r of s.remediation.values()) {
        if (!r.series) continue;
        expect(r.series.time_h[0]).toBe(48);
        expect(r.series.time_h.at(-1)).toBe(96);
        for (const ref of r.series.flow.keys()) expect(ref.startsWith("link:leak_pipe")).toBe(false);
        if (s.spec.event_class.endsWith("_leak")) expect(r.series.derived.length).toBeGreaterThan(0);
      }
    }
  }, 120_000);

  it("a single changed byte is rejected", async () => {
    const e = m.scenarios[0]!;
    const b = bytes(e.file);
    b[b.length - 2] = b[b.length - 2] === 0x31 ? 0x32 : 0x31;
    await expect(verifyScenarioBytes(b, "library", e)).rejects.toThrow(/manifest/);
  });

  it("final status comes only from Core's outcome", async () => {
    const e = m.scenarios.find((s) => s.key === "abrupt-leak-22-medium")!;
    const s = await verifyScenarioBytes(bytes(e.file), "library", e);
    expect(verificationStatus(s.remediation.get("isolate_pipe:22")!).status).toBe("resolved");
    expect(verificationStatus(s.remediation.get("none:None")!).status).toBe("not_resolved");
    expect(verificationStatus(null).status).toBe("unavailable");
    const sensor = m.scenarios.find((x) => x.event_class === "sensor_bias")!;
    const t = await verifyScenarioBytes(bytes(sensor.file), "library", sensor);
    // sensor faults have no hydraulic effect: Core's resolved is null → never shown as resolved
    expect(verificationStatus(t.remediation.get("none:None")!).status).toBe("unavailable");
  });

  it("the manifest's hashes match the files", async () => {
    for (const e of m.scenarios.slice(0, 10)) expect(await sha256Hex(bytes(e.file))).toBe(e.sha256);
  });
});
