import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { parseCanonical } from "../../src/contract/canonical";
import { normaliseObservation } from "../../src/domain/normalise";
import { startAt } from "../../src/lab/IntroduceLeak";
import { maxAbs, simFromNominal, simFromTruth } from "../../src/scenario/sim";

/* Full hydraulic states now come from Main's contract 2.0 sections: the nominal model (operator `nominal`) and the
 * true network (reveal `truth`). These checks read a committed Scenario Library package. */
/* eslint-disable @typescript-eslint/no-explicit-any */
const read = (f: string) => parseCanonical(new Uint8Array(fs.readFileSync(f))) as Record<string, any>;
const lib = read("library/manifest.json");
const entry = lib.scenarios.find((s: any) => s.event_class === "abrupt_leak" && s.severity_label === "high");
const dir = `library/packages/${entry.key}`;
const sec = {
  network: read(`${dir}/operator/network.json`),
  observed: read(`${dir}/operator/observed.json`),
  nominal: read(`${dir}/operator/nominal.json`),
};
const truth = read(`${dir}/reveal/truth.json`);
const obs = normaliseObservation(sec as any);
const { network, time_s } = obs;

describe("Main's hydraulic states (contract 2.0)", () => {
  const t = simFromTruth(truth, network, time_s, entry.key);
  const n = simFromNominal(sec.nominal, network, time_s);
  it("the true state is the package's hidden state, every link and junction, on the scenario's time axis", () => {
    expect(t.flow.size).toBe(network.links.length);
    expect(t.pressure.size).toBe(9);
    expect(t.kind).toBe("simulator_truth");
    expect(n.kind).toBe("model_output");
    expect(maxAbs(t)).toBeGreaterThan(0);
    for (const [ref, v] of t.pressure) expect(v).toEqual(truth.data.hidden_state.pressure[ref.slice(5)]);
  });
  it("flow-meter pipes agree with the measured flow within the meter noise", () => {
    for (const [ref, s] of obs.observed.flow)
      s.v.forEach((x, i) =>
        expect(Math.abs(x! - t.flow.get(ref)![i]!)).toBeLessThanOrEqual(0.06 * Math.abs(x!) + 0.05),
      );
  });
  it("no leak before its onset (corrected hydraulic model); a real outflow after it", () => {
    const start = truth.data.ground_truth.start_time as number;
    const k = time_s.findIndex((x) => x >= start);
    expect(t.leakFlow).not.toBeNull();
    expect(Math.max(...t.leakFlow!.slice(0, k).map(Math.abs))).toBeLessThan(1e-6);
    expect(t.leakFlow![k + 2]!).toBeGreaterThan(0.5);
    const pipe = `link:${truth.data.ground_truth.location}` as const;
    expect(Math.abs(t.flow.get(pipe)![k + 4]! - n.flow.get(pipe)![k + 4]!)).toBeGreaterThan(0.5);
  });
  it("refuses another time axis, a missing pipe or a gap; never fills gaps", () => {
    expect(() => simFromNominal(sec.nominal, network, time_s.slice(1))).toThrow(/time axis/);
    const gap = structuredClone(truth);
    delete gap.data.hidden_state.flow["31"];
    expect(() => simFromTruth(gap, network, time_s, "x")).toThrow(/no complete flow for link 31/);
    const nul = structuredClone(truth);
    nul.data.hidden_state.flow["31"][5] = null;
    expect(() => simFromTruth(nul, network, time_s, "x")).toThrow(/no complete flow for link 31/);
    expect(() => simFromTruth({ data: { hidden_state: { pressure: {} } } }, network, time_s, "x")).toThrow(
      /no full flow state/,
    );
  });
});

describe("Introduce leak start time", () => {
  const range = [108000, 158400];
  it("snaps to Main's report step and stays inside Main's range", () => {
    expect(startAt(138600, range, 1800)).toBe(138600);
    expect(startAt(138000, range, 1800)).toBe(138600);
    expect(startAt(100000, range, 1800)).toBeNull();
    expect(startAt(200000, range, 1800)).toBeNull();
    expect(startAt(null, range, 1800)).toBeNull();
  });
});
