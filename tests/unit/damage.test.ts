import { describe, expect, it } from "vitest";
import { damageShape, pipeFrame, pipeIdFromHash } from "../../src/damage/geometry";
import {
  parseDamage,
  parseDamageTruth,
  parseDimension,
  showDimension,
  DamageError,
} from "../../src/damage/record";
import { pressureUnitOf } from "../../src/domain/normalise";
import fixtures from "./fixtures/core-damage-truth.json";

/** Real Core output (backend damage.truth_payload for seed 7000123), not hand-written records. */
const fx = fixtures as Record<
  string,
  { record: Record<string, unknown>; hydraulic_consistency: Record<string, unknown> }
>;
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

describe("damage record validation (Core -> 3D)", () => {
  it("accepts every damage type Core produces", () => {
    for (const k of ["longitudinal_crack", "transverse_crack", "burst", "unclassified"]) {
      const t = parseDamageTruth(fx[k]);
      expect(t.record.damageType).toBe(k);
      expect(t.record.status).toBe("CONFIRMED_SIMULATED");
      expect(t.record.pipeId).toBe("111");
    }
  });
  it("keeps unknown dimensions unknown, never zero", () => {
    const u = parseDamageTruth(fx.unclassified!).record;
    expect(u.lengthMm.value).toBeNull();
    expect(showDimension(u.lengthMm)).toBe("Not established");
    expect(showDimension(parseDamageTruth(fx.longitudinal_crack!).record.depthMm)).toBe("Not established");
  });
  it("rejects negative, non-finite, unknown-with-value and sourceless measured dimensions", () => {
    expect(() =>
      parseDimension({ value: -1, unit: "mm", provenance: "SIMULATION_GROUND_TRUTH" }, "x"),
    ).toThrow(DamageError);
    expect(() =>
      parseDimension({ value: Number.NaN, unit: "mm", provenance: "SIMULATION_GROUND_TRUTH" }, "x"),
    ).toThrow(DamageError);
    expect(() => parseDimension({ value: 0, unit: "mm", provenance: "UNKNOWN" }, "x")).toThrow(DamageError);
    expect(() => parseDimension({ value: 3, unit: "mm", provenance: "MEASURED" }, "x")).toThrow(DamageError);
    expect(
      parseDimension({ value: 3, unit: "mm", provenance: "ESTIMATED", source: "m", uncertainty: [2, 5] }, "x")
        .uncertainty,
    ).toEqual([2, 5]);
    expect(() =>
      parseDimension(
        { value: 9, unit: "mm", provenance: "ESTIMATED", source: "m", uncertainty: [2, 5] },
        "x",
      ),
    ).toThrow(DamageError);
  });
  it("rejects an unsupported schema, unknown type, or out-of-range position", () => {
    const r = clone(fx.burst!.record);
    expect(() => parseDamage({ ...r, schema_version: "damage-2.0" })).toThrow(/unsupported/);
    expect(() => parseDamage({ ...r, damage_type: "implosion" })).toThrow(DamageError);
    expect(() =>
      parseDamage({
        ...r,
        longitudinal_position: { value: 1.5, unit: "fraction", provenance: "SIMULATION_GROUND_TRUTH" },
      }),
    ).toThrow(/fraction/);
    expect(() => parseDamage(null)).toThrow(DamageError);
  });
  it("carries Core's hydraulic cross-check but treats it as a report", () => {
    const t = parseDamageTruth(fx.longitudinal_crack!);
    expect(t.check.status).toBe("computed");
    if (t.check.status === "computed") expect(t.check.coreLeakFlowLs).toBeGreaterThan(0);
  });
});

describe("parametric damage geometry", () => {
  const D = 254;
  it("longitudinal crack runs along the axis; transverse runs around it", () => {
    const lon = damageShape(parseDamageTruth(fx.longitudinal_crack!).record, D);
    const tra = damageShape(parseDamageTruth(fx.transverse_crack!).record, D);
    expect(lon.kind).toBe("band");
    expect(tra.kind).toBe("band");
    if (lon.kind === "band" && tra.kind === "band") {
      expect(lon.type).toBe("longitudinal");
      expect(lon.heightM).toBeGreaterThan(lon.thetaLength * pipeFrame(D).radiusM); // long axially, narrow around
      expect(tra.type).toBe("transverse");
      expect(tra.thetaLength).toBeGreaterThan(tra.heightM / pipeFrame(D).radiusM); // wide around, narrow axially
    }
  });
  it("draws a hairline crack at a minimum visible width and says so", () => {
    const rec = parseDamageTruth(fx.longitudinal_crack!).record;
    const real = damageShape(rec, D); // Core's own width (3.7 mm on a 254 mm pipe) is above the minimum: drawn true
    expect(real.kind === "band" && real.exaggerated).toBe(false);
    const s = damageShape({ ...rec, widthMm: { ...rec.widthMm, value: 0.4 } }, D);
    expect(s.kind === "band" && s.exaggerated).toBe(true);
    expect(s.kind === "band" && s.widthDrawnMm).toBeCloseTo(0.012 * D, 6);
  });
  it("a burst is an opening; unknown shape with known area is an equivalent circle of that exact area", () => {
    const b = damageShape(parseDamageTruth(fx.burst!).record, D);
    expect(b.kind === "opening" && b.type).toBe("burst");
    const u = parseDamageTruth(fx.unclassified!).record;
    const s = damageShape(u, D);
    expect(s.kind).toBe("opening");
    if (s.kind === "opening")
      expect(Math.PI * s.majorM * 1000 * s.minorM * 1000).toBeCloseTo(u.areaMm2.value!, 3);
  });
  it("never draws geometry for a hypothesis or without a diameter", () => {
    const r = parseDamage({ ...clone(fx.longitudinal_crack!.record), status: "SUSPECTED_NOT_CONFIRMED" });
    expect(damageShape(r, D).kind).toBe("none");
    const ok = parseDamageTruth(fx.longitudinal_crack!).record;
    expect(damageShape({ ...ok, pipeDiameterMm: null }, null).kind).toBe("none");
  });
  it("crack length is clamped to the drawn segment, circumference span to <90%", () => {
    const rec = parseDamageTruth(fx.longitudinal_crack!).record;
    const huge = { ...rec, lengthMm: { ...rec.lengthMm, value: 1e6 } };
    const s = damageShape(huge, D);
    expect(s.kind === "band" && s.heightM).toBeLessThanOrEqual(pipeFrame(D).segmentM);
    const tr = parseDamageTruth(fx.transverse_crack!).record;
    const t = damageShape({ ...tr, lengthMm: { ...tr.lengthMm, value: 1e6 } }, D);
    expect(t.kind === "band" && t.thetaLength).toBeLessThanOrEqual(0.9 * 2 * Math.PI + 1e-9);
  });
});

describe("canonical pipe id routing", () => {
  it("parses #pipe/<id> and nothing else", () => {
    expect(pipeIdFromHash("#pipe/111")).toBe("111");
    expect(pipeIdFromHash("#/pipe/21")).toBe("21");
    expect(pipeIdFromHash("#pipe/")).toBeNull();
    expect(pipeIdFromHash("#twin")).toBeNull();
    expect(pipeIdFromHash("#pipe/../../etc")).toBeNull();
    expect(pipeIdFromHash("#pipe/<script>")).toBeNull();
    expect(pipeIdFromHash("#pipe/%E0%A4%A")).toBeNull();
  });
});

describe("pressure unit migration", () => {
  it("accepts psi and the legacy m, defaults unknown to the legacy label", () => {
    expect(pressureUnitOf({ pressure: "psi" })).toBe("psi");
    expect(pressureUnitOf({ pressure: "m" })).toBe("m");
    expect(pressureUnitOf(undefined)).toBe("m");
  });
});
