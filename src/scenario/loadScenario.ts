import { parseCanonical } from "../contract/canonical";
import { parseRegistry } from "../contract/registry";
import { sha256Hex } from "../contract/sha256";
import { verifyOperatorFiles, verifyReveal, type Check } from "../contract/verify";
import { linkRef, nodeRef, type OperatorIncident, type Revealed } from "../domain/types";
import { normaliseRemediation, type RemRun } from "./remediation";
import { simFromNominal, simFromTruth, type SimState } from "./sim";

/** Scenario Library: AquaScope Main's contract 2.0 packages (library/packages/<key>/{operator,reveal}), produced by
 * `backend/scripts/export_package.py library`. The manifest is pinned by library/ROOT.txt (embedded in this build);
 * each package is verified by the same operator (L0–L4) and reveal (L5) checks as the Operator Exercise. */
export type ScenarioMode = "library";
export type ManifestEntry = {
  key: string;
  operator_root: string;
  reveal_commitment: string;
  event_class: string;
  location: string | null;
  severity: number;
  severity_label: string;
  seed: number;
  mismatch: number;
  category: string;
  diagnosis_status: string;
  confirmation_status: string;
  decision: string;
};
export type Capabilities = {
  classes: string[];
  class_family: Record<string, string>;
  valid_locations: Record<string, string[]>;
  ranges: Record<string, number[]> & { start_time_step_s: number };
  sim_duration_s: number;
  report_step_s: number;
};
export type LibraryManifest = {
  aquascope_commit: string;
  commit_dirty: boolean;
  hydraulic_model: string;
  generated_utc: string;
  classification: string;
  category_rule: string;
  capabilities: Capabilities;
  scenarios: ManifestEntry[];
};

/* eslint-disable @typescript-eslint/no-explicit-any -- parsed JSON is checked before typed use */
/** Main's capabilities (GET /api/live/capabilities, or the library manifest's copy) in this app's shape. */
export function capabilitiesFromMain(cap: any): Capabilities {
  if (!Array.isArray(cap?.classes) || !Array.isArray(cap?.start_time_s) || !cap?.timeline)
    throw new Error("Main's capabilities are not in the expected form");
  return {
    classes: cap.classes.map((c: any) => c.id),
    class_family: Object.fromEntries(cap.classes.map((c: any) => [c.id, c.family])),
    valid_locations: Object.fromEntries(cap.classes.map((c: any) => [c.id, c.locations])),
    ranges: {
      severity: cap.severity,
      mismatch: [Math.min(...cap.mismatch_levels), Math.max(...cap.mismatch_levels)],
      start_time_s: cap.start_time_s,
      start_time_step_s: cap.start_time_step_s,
    } as Capabilities["ranges"],
    sim_duration_s: cap.timeline.duration_s,
    report_step_s: cap.timeline.report_step_s,
  };
}

/** A library scenario, verified and normalised. Its truth is present (library = author mode) but shown on request. */
export type LoadedScenario = {
  key: string;
  mode: ScenarioMode;
  classification: string;
  scenarioId: string;
  spec: Record<string, unknown> & {
    event_class: string;
    location: string | null;
    severity: number;
    mismatch: number;
    seed: number;
    start_time: number | null;
  };
  physical: Record<string, number>;
  coreCommit: string;
  generatedUtc: string;
  /** Main's compute time is not recorded in packages (wall-clock values break byte-identical re-export) */
  coreCompute_s: number | null;
  sha256: string;
  incident: OperatorIncident;
  truth: Revealed;
  remediation: Map<string, RemRun>;
  plan: CorePlan;
  /** Main's model of the normal network and the scenario's true network, every pipe and junction */
  nominal: SimState;
  truthState: SimState;
  checks: Check[];
};
export type CoreAfter = {
  delivered_fraction?: number;
  leak_volume_m3?: number;
  leak_flow_mean_L_s?: number;
  demand_deficit_m3?: number;
  junctions_below_min_service_pressure?: string[];
  [k: string]: unknown;
};
export type CorePlan = {
  recommendation: { kind: string; target: string | null; reason?: string; [k: string]: unknown };
  explanation?: { alternatives_not_chosen?: string[]; [k: string]: unknown };
  disclaimer?: string;
  execution_status?: string;
  candidates: {
    id: string;
    kind: string;
    target: string | null;
    role: string;
    description: string;
    labels: string[];
    lock_reasons: string[];
    unlocked: boolean;
    screened_out: boolean;
    screen_reasons: string[];
  }[];
  ranked: {
    id: string;
    kind: string;
    target: string | null;
    rank: number | null;
    role: string;
    eligible: boolean;
    ineligible_reasons: string[];
    verdict: string;
    warnings: string[];
    labels: string[];
    after: CoreAfter;
    leak_volume_avoided_m3: number | null;
    min_pressure_margin_m: number | null;
    demand_deficit_m3: number | null;
    pressure_deviation_reduction_m: number | null;
    constraint_checks?: unknown;
  }[];
};

export class ScenarioError extends Error {
  constructor(
    msg: string,
    readonly checks: Check[],
  ) {
    super(msg);
  }
}

type Fetcher = (url: string) => Promise<Response>;
const get = async (f: Fetcher, url: string) => {
  const r = await f(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
};
const NAME = /^[a-z0-9][a-z0-9_-]{0,62}\.json$/;

/** Manifest bytes must hash to the root embedded in this build (library/ROOT.txt). */
export async function loadManifest(root: string, f: Fetcher = fetch): Promise<LibraryManifest> {
  const b = await get(f, "library/manifest.json");
  const h = await sha256Hex(b);
  if (h !== root)
    throw new Error(
      `library manifest ${h.slice(0, 12)}… is not the one built into this app (${root.slice(0, 12)}…)`,
    );
  const m = parseCanonical(b) as any;
  if (m?.schema !== "aquascope.library.manifest" || !/^2\./.test(m.schema_version))
    throw new Error(`unsupported library manifest ${m?.schema} ${m?.schema_version}`);
  return { ...m, capabilities: capabilitiesFromMain(m.capabilities) } as LibraryManifest;
}

async function fetchHalf(f: Fetcher, base: string, extra: string[]): Promise<Record<string, Uint8Array>> {
  const files: Record<string, Uint8Array> = {};
  for (const n of ["manifest.core.json", "manifest.json", ...extra]) files[n] = await get(f, base + n);
  const core = parseCanonical(files["manifest.core.json"]!) as { sections?: { file?: unknown }[] };
  for (const e of core.sections ?? []) {
    const n = String(e.file);
    if (!NAME.test(n)) throw new Error(`illegal section name ${n}`);
    files[n] = await get(f, base + n);
  }
  return files;
}

export async function loadLibraryScenario(
  m: LibraryManifest,
  key: string,
  f: Fetcher = fetch,
): Promise<LoadedScenario> {
  const e = m.scenarios.find((s) => s.key === key);
  if (!e) throw new ScenarioError(`no library scenario ${key}`, []);
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(key)) throw new ScenarioError(`bad scenario key ${key}`, []);
  const base = `library/packages/${key}/`;
  const opFiles = await fetchHalf(f, `${base}operator/`, []);
  const registry = parseRegistry(`${key} ${e.operator_root} ${e.reveal_commitment}\n`);
  const op = await verifyOperatorFiles(opFiles, registry, key);
  if (!op.ok) throw new ScenarioError(op.error, op.checks);
  const rvFiles = await fetchHalf(f, `${base}reveal/`, ["link.json"]);
  const rv = await verifyReveal(
    op.value,
    Object.entries(rvFiles).map(([name, bytes]) => ({ name, bytes })),
  );
  if (!rv.ok) throw new ScenarioError(rv.error, [...op.checks, ...rv.checks]);
  const checks = [...op.checks, ...rv.checks];
  const inc = op.value.incident;
  try {
    const truthEnv = rv.value.sections.truth!;
    const remEnv = rv.value.sections.remediation;
    if (!remEnv) throw new Error("library package has no remediation section");
    return {
      key,
      mode: "library",
      classification: m.classification,
      scenarioId: truthEnv.data.scenario_id,
      spec: truthEnv.data.scenario.spec,
      physical: truthEnv.data.ground_truth.physical_parameters,
      coreCommit: inc.core.commit,
      generatedUtc: m.generated_utc,
      coreCompute_s: null,
      sha256: op.value.operatorRoot,
      incident: inc,
      truth: rv.value.revealed,
      remediation: normaliseRemediation(
        remEnv.data,
        nodeRef,
        linkRef,
        new Set(inc.network.links.map((l) => l.id)),
      ),
      plan: op.value.sections.decisions!.data.plan,
      nominal: simFromNominal(op.value.sections.nominal, inc.network, inc.time_s),
      truthState: simFromTruth(truthEnv, inc.network, inc.time_s, key),
      checks,
    };
  } catch (err) {
    throw new ScenarioError(`${key}: ${(err as Error).message}`, checks);
  }
}
