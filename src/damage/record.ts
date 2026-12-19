/* Pipe damage record as released by Core after the facilitator reveal (truth section, `data.damage`), schema damage-1.0.
 * 3D never computes damage: it validates what Core sent and draws it. Nothing here defaults an unknown to zero. */
export type DamageType = "longitudinal_crack" | "transverse_crack" | "burst" | "unclassified";
export type DamageStatus = "CONFIRMED_SIMULATED" | "SUSPECTED_NOT_CONFIRMED" | "UNKNOWN";
export type DimProvenance = "SIMULATION_GROUND_TRUTH" | "MEASURED" | "ESTIMATED" | "UNKNOWN";
export type DimUnit = "mm" | "mm2" | "fraction" | "L/s" | "deg";
export type Dimension = {
  value: number | null;
  unit: DimUnit;
  provenance: DimProvenance;
  uncertainty: [number, number] | null;
  source: string | null;
};
export type DamageRecord = {
  schemaVersion: string;
  damageId: string;
  scenarioId: string;
  pipeId: string;
  damageType: DamageType;
  status: DamageStatus;
  longitudinalPosition: Dimension;
  circumferentialDeg: Dimension;
  lengthMm: Dimension;
  widthMm: Dimension;
  depthMm: Dimension;
  areaMm2: Dimension;
  dischargeLs: Dimension;
  pipeDiameterMm: number | null;
  pipeLengthM: number | null;
  evidenceSource: string;
  note: string;
};
export type HydraulicCheck =
  | { status: "not_available" }
  | {
      status: "computed";
      impliedCd: number;
      consistent: boolean;
      coreLeakFlowLs: number;
      headM: number;
      note: string;
    };
export type DamageTruth = { record: DamageRecord; check: HydraulicCheck };

export class DamageError extends Error {}

const TYPES: readonly string[] = ["longitudinal_crack", "transverse_crack", "burst", "unclassified"];
const STATUSES: readonly string[] = ["CONFIRMED_SIMULATED", "SUSPECTED_NOT_CONFIRMED", "UNKNOWN"];
const PROVS: readonly string[] = ["SIMULATION_GROUND_TRUTH", "MEASURED", "ESTIMATED", "UNKNOWN"];
const UNITS: readonly string[] = ["mm", "mm2", "fraction", "L/s", "deg"];

const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === "object" && x !== null && !Array.isArray(x);
const str = (o: Record<string, unknown>, k: string): string => {
  const v = o[k];
  if (typeof v !== "string" || v === "") throw new DamageError(`damage.${k} must be a non-empty string`);
  return v;
};
const oneOf = <T extends string>(o: Record<string, unknown>, k: string, allowed: readonly string[]): T => {
  const v = str(o, k);
  if (!allowed.includes(v)) throw new DamageError(`damage.${k} has unsupported value '${v}'`);
  return v as T;
};
const optNum = (v: unknown, name: string): number | null => {
  if (v === null || v === undefined) return null;
  if (typeof v !== "number" || !Number.isFinite(v) || v <= 0)
    throw new DamageError(`damage.${name} must be a positive number or null`);
  return v;
};

export function parseDimension(x: unknown, name: string): Dimension {
  if (!isObj(x)) throw new DamageError(`damage.${name} must be an object`);
  const provenance = oneOf<DimProvenance>(x, "provenance", PROVS);
  const unit = oneOf<DimUnit>(x, "unit", UNITS);
  const raw = x.value;
  if (provenance === "UNKNOWN") {
    if (raw !== null && raw !== undefined)
      throw new DamageError(`damage.${name}: an UNKNOWN dimension cannot carry a value`);
    return { value: null, unit, provenance, uncertainty: null, source: null };
  }
  if (typeof raw !== "number" || !Number.isFinite(raw))
    throw new DamageError(`damage.${name}: ${provenance} needs a finite value`);
  if (unit !== "deg" && raw < 0) throw new DamageError(`damage.${name}: dimensions cannot be negative`);
  const source = typeof x.source === "string" && x.source !== "" ? x.source : null;
  if ((provenance === "MEASURED" || provenance === "ESTIMATED") && source === null)
    throw new DamageError(`damage.${name}: ${provenance} needs its source`);
  let uncertainty: [number, number] | null = null;
  if (x.uncertainty !== null && x.uncertainty !== undefined) {
    const u = x.uncertainty;
    if (
      !Array.isArray(u) ||
      u.length !== 2 ||
      typeof u[0] !== "number" ||
      typeof u[1] !== "number" ||
      !(u[0] <= raw && raw <= u[1])
    )
      throw new DamageError(`damage.${name}: uncertainty must be [low, high] containing the value`);
    if (provenance !== "ESTIMATED")
      throw new DamageError(`damage.${name}: only ESTIMATED values carry an interval`);
    uncertainty = [u[0], u[1]];
  }
  return { value: raw, unit, provenance, uncertainty, source };
}

export function parseDamage(x: unknown): DamageRecord {
  if (!isObj(x)) throw new DamageError("damage record must be an object");
  const schemaVersion = str(x, "schema_version");
  if (!/^damage-1\./.test(schemaVersion))
    throw new DamageError(`unsupported damage schema '${schemaVersion}'`);
  const dim = (k: string) => parseDimension(x[k] ?? { provenance: "UNKNOWN", unit: "mm", value: null }, k);
  const rec: DamageRecord = {
    schemaVersion,
    damageId: str(x, "damage_id"),
    scenarioId: str(x, "scenario_id"),
    pipeId: str(x, "pipe_id"),
    damageType: oneOf<DamageType>(x, "damage_type", TYPES),
    status: oneOf<DamageStatus>(x, "status", STATUSES),
    longitudinalPosition: dim("longitudinal_position"),
    circumferentialDeg: dim("circumferential_position_deg"),
    lengthMm: dim("crack_length_mm"),
    widthMm: dim("crack_width_mm"),
    depthMm: dim("crack_depth_mm"),
    areaMm2: dim("effective_opening_area_mm2"),
    dischargeLs: dim("leak_discharge_L_s"),
    pipeDiameterMm: optNum(x.pipe_diameter_mm, "pipe_diameter_mm"),
    pipeLengthM: optNum(x.pipe_length_m, "pipe_length_m"),
    evidenceSource: str(x, "evidence_source"),
    note: typeof x.note === "string" ? x.note : "",
  };
  const f = rec.longitudinalPosition.value;
  if (f !== null && (f < 0 || f > 1))
    throw new DamageError("damage.longitudinal_position must be a fraction in [0, 1]");
  return rec;
}

export function parseDamageTruth(x: unknown): DamageTruth {
  if (!isObj(x)) throw new DamageError("damage payload must be an object");
  const record = parseDamage(x.record);
  const c = x.hydraulic_consistency;
  let check: HydraulicCheck = { status: "not_available" };
  if (isObj(c) && c.status === "computed") {
    const n = (k: string): number => {
      const v = c[k];
      if (typeof v !== "number" || !Number.isFinite(v))
        throw new DamageError(`hydraulic_consistency.${k} must be a number`);
      return v;
    };
    check = {
      status: "computed",
      impliedCd: n("implied_Cd"),
      consistent: c.consistent === true,
      coreLeakFlowLs: n("core_leak_flow_L_s"),
      headM: n("head_m"),
      note: typeof c.note === "string" ? c.note : "",
    };
  }
  return { record, check };
}

/** What the panel shows for one dimension: provenance label and value; unknown is never a number. */
export const PROV_LABEL: Record<DimProvenance, string> = {
  SIMULATION_GROUND_TRUTH: "SIMULATED GROUND TRUTH",
  MEASURED: "MEASURED",
  ESTIMATED: "ESTIMATED",
  UNKNOWN: "UNKNOWN",
};
export function showDimension(d: Dimension, digits = 1): string {
  if (d.value === null) return "Not established";
  const u = d.unit === "mm2" ? "mm²" : d.unit;
  const core = `${d.value.toFixed(digits)} ${u}`;
  return d.uncertainty
    ? `${core} (${d.uncertainty[0].toFixed(digits)}–${d.uncertainty[1].toFixed(digits)})`
    : core;
}
