import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { parseCanonical } from "../../src/contract/canonical";
import { startAt } from "../../src/lab/IntroduceLeak";
import { maxAbs, parseSim } from "../../src/scenario/sim";

/* library/sim: Core's full hydraulic state per scenario. These checks read the committed files. */
const read = (f: string) => parseCanonical(new Uint8Array(fs.readFileSync(f))) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const pkg = read("library/scenarios/abrupt-leak-22-medium.json");
const sim = read("library/sim/abrupt-leak-22-medium.json");
const nominal = read("library/sim/nominal.json");
const time_s: number[] = pkg.sections.observed.data.telemetry.time;
const links = pkg.sections.network.data.links.map((l: { id: string }) => l.id) as string[];
const junctions = ["10", "11", "12", "13", "21", "22", "23", "31", "32"];
const expect0 = {
  key: "abrupt-leak-22-medium",
  time_s,
  links,
  junctions,
  commit: pkg.source.aquascope_commit,
};

describe("Core simulation sidecars", () => {
  it("is the same Core run as the package: pressures equal the package's hidden state (3 dp rounding)", () => {
    const hidden = pkg.sections.truth.data.hidden_state.pressure as Record<string, number[]>;
    for (const [n, v] of Object.entries(hidden))
      v.forEach((x, i) => expect(Math.abs(sim.pressure_m[n][i] - x)).toBeLessThanOrEqual(0.0005));
    expect(sim.spec).toEqual(pkg.spec);
  });
  it("flow-meter pipes agree with the measured flow within the meter noise", () => {
    const obs = pkg.sections.observed.data.telemetry.flow as Record<string, number[]>;
    for (const [id, v] of Object.entries(obs))
      v.forEach((x, i) =>
        expect(Math.abs(x - sim.flow_L_s[id][i])).toBeLessThanOrEqual(
          0.06 * Math.abs(sim.flow_L_s[id][i]) + 0.05,
        ),
      );
  });
  it("parses with every link and the scenario's own time axis", () => {
    const s = parseSim(sim, expect0);
    expect(s.flow.size).toBe(links.length);
    expect(s.pressure.size).toBe(9);
    expect(s.kind).toBe("simulator_truth");
    expect(maxAbs(s)).toBeGreaterThan(0);
  });
  it("nominal is Core's model output, not simulator truth", () => {
    expect(parseSim(nominal, { ...expect0, key: "nominal" }).kind).toBe("model_output");
  });
  it("refuses a file for another scenario, another time axis or a missing pipe; never fills gaps", () => {
    expect(() => parseSim(sim, { ...expect0, key: "abrupt-leak-12-medium" })).toThrow(/file is for/);
    expect(() => parseSim(sim, { ...expect0, time_s: time_s.slice(1) })).toThrow(/time axis/);
    const gap = structuredClone(sim);
    delete gap.flow_L_s["31"];
    expect(() => parseSim(gap, expect0)).toThrow(/no flow for link 31/);
    const nan = structuredClone(sim);
    nan.flow_L_s["31"][5] = null;
    expect(() => parseSim(nan, expect0)).toThrow(/no flow for link 31/);
  });
  it("the leak shows in Core's own flow: pipe 22 carries more water after onset than the normal network", () => {
    const k = time_s.findIndex((t) => t >= pkg.spec.start_time) + 4;
    expect(sim.flow_L_s["22"][k]).toBeGreaterThan(nominal.flow_L_s["22"][k] + 1);
  });
});

describe("Introduce leak start time", () => {
  const range = [108000, 158400];
  it("snaps to Core's report step and stays inside Core's range", () => {
    expect(startAt(138600, range, 1800)).toBe(138600);
    expect(startAt(138000, range, 1800)).toBe(138600);
    expect(startAt(100000, range, 1800)).toBeNull();
    expect(startAt(200000, range, 1800)).toBeNull();
    expect(startAt(null, range, 1800)).toBeNull();
  });
});

describe("simulation manifest", () => {
  it("hashes to the root built into the app, covers every library scenario, and every file matches", async () => {
    const { createHash } = await import("node:crypto");
    const h = (b: Buffer) => createHash("sha256").update(b).digest("hex");
    const mb = fs.readFileSync("library/sim/manifest.json");
    expect(h(mb)).toBe(fs.readFileSync("library/sim/ROOT.txt", "utf8").trim());
    const m = read("library/sim/manifest.json");
    expect(m.library_manifest_sha256).toBe(h(fs.readFileSync("library/manifest.json")));
    const lib = read("library/manifest.json");
    expect(new Set(m.files.map((f: { key: string }) => f.key))).toEqual(
      new Set(["nominal", ...lib.scenarios.map((s: { key: string }) => s.key)]),
    );
    for (const f of m.files) expect(h(fs.readFileSync(`library/sim/${f.file}`))).toBe(f.sha256);
  });
});
