/** Turns what AquaScope Main's live session returns into the app's domain model, with the SAME checks as recorded
 * packages: canonical JSON, section schemas, truth redaction, references, hashes, the reveal commitment, plus the truth
 * commitment Main published right after the simulation. Anything that fails is refused, never partially shown. */
import { parseCanonical } from "../contract/canonical";
import { parseRegistry } from "../contract/registry";
import { errorsOf, sectionData, validators } from "../contract/schemas";
import { sha256Hex } from "../contract/sha256";
import {
  findTruth,
  verifyOperatorFiles,
  verifyReveal,
  type Check,
  type VerifiedOperator,
} from "../contract/verify";
import { normaliseObservation } from "../domain/normalise";
import { linkRef, nodeRef, type Network, type OperatorIncident, type Revealed } from "../domain/types";
import { normaliseRemediation, type RemRun } from "../scenario/remediation";
import { simFromNominal, simFromTruth, type SimState } from "../scenario/sim";
import { truthMatchesCommitment, type Files } from "./mainClient";

/* eslint-disable @typescript-eslint/no-explicit-any -- parsed JSON is schema-checked before typed use */
const bytesOf = (files: Files) =>
  Object.fromEntries(Object.entries(files).map(([n, t]) => [n, new TextEncoder().encode(t)]));

export class LiveDataError extends Error {
  constructor(
    msg: string,
    readonly checks: Check[] = [],
  ) {
    super(msg);
  }
}

export type LiveObservation = {
  network: Network;
  time_s: number[];
  observed: OperatorIncident["observed"];
  nominal: OperatorIncident["nominal"];
  /** Main's nominal model of the normal network, every pipe and junction (model output, not a measurement) */
  nominalState: SimState;
};

/** Stage 1: network + telemetry + nominal model. Canonical, schema-valid, no truth. */
export function observationFromFiles(files: Files): LiveObservation {
  const want = ["network.json", "nominal.json", "observed.json"];
  const names = Object.keys(files).sort();
  if (names.join() !== want.join())
    throw new LiveDataError(`unexpected observation files ${names.join(", ")}`);
  const sections: Record<string, any> = {};
  for (const [n, b] of Object.entries(bytesOf(files))) {
    let env: any;
    try {
      env = parseCanonical(b) as any;
    } catch (e) {
      throw new LiveDataError(`${n}: ${(e as Error).message}`);
    }
    const shape: unknown = env; // validated separately: the validator's type guard would narrow env itself
    if (!validators.section(shape)) throw new LiveDataError(`${n}: ${errorsOf(validators.section)}`);
    if (`${env.section}.json` !== n) throw new LiveDataError(`${n} declares section ${env.section}`);
    if (!sectionData[env.section]!(env.data))
      throw new LiveDataError(`${n}: ${errorsOf(sectionData[env.section]!)}`);
    if (["simulator_truth", "evaluation"].includes(env.visibility))
      throw new LiveDataError(`${n} has reveal-only visibility ${env.visibility}`);
    const hit = findTruth(env);
    if (hit) throw new LiveDataError(`${n}: ${hit}`);
    sections[env.section] = env;
  }
  const o = normaliseObservation(sections);
  return {
    network: o.network,
    time_s: o.time_s,
    observed: o.observed,
    nominal: o.nominal,
    nominalState: simFromNominal(sections.nominal, o.network, o.time_s),
  };
}

export type LiveOperator = VerifiedOperator & {
  checks: Check[];
  /** Main's own decision (contract 2.0 R1): act_now | investigate | abstain, with its uncertainty */
  decision: {
    kind: "act_now" | "investigate" | "abstain";
    summary: string;
    plan_recommendation: { kind: string; target: string | null; reason: string | null };
    field_tasks: { kind: string; target: string | null; description: string | null }[];
    uncertainty: any;
  };
  operatorConfirmation: { operator_id: string; note: string; at_utc: string } | null;
  automatic: { decision?: { kind: string } } | null;
  plan: any;
};

/** Stage 2: the complete operator package. Verified L0–L4 by the app's own verifier. The trust anchor is the loopback
 * session with Main, so the registry entry is the root just received (there is no build-time registry for a run that
 * did not exist at build time); every other check is unchanged. */
export async function operatorFromFiles(files: Files): Promise<LiveOperator> {
  const b = bytesOf(files);
  if (!b["manifest.core.json"]) throw new LiveDataError("operator package has no manifest");
  const core = parseCanonical(b["manifest.core.json"]!) as any;
  const root = await sha256Hex(b["manifest.core.json"]!);
  const reg = parseRegistry(`${core.package_id} ${root} ${core.reveal_commitment?.value}\n`);
  const r = await verifyOperatorFiles(b, reg, core.package_id);
  if (!r.ok) throw new LiveDataError(r.error, r.checks);
  const d = r.value.sections.decisions!.data;
  return {
    ...r.value,
    checks: r.checks,
    decision: d.decision,
    operatorConfirmation: d.operator_confirmation ?? null,
    automatic: d.automatic ?? null,
    plan: d.plan,
  };
}

export type LiveOutcome = {
  verdict: "resolved" | "not_resolved" | "no_action" | "not_applicable";
  summary: string;
  label: string;
  run: RemRun;
  none: RemRun | null;
};

/** Stage 3: Main's simulated outcome of the recorded decision (operator-safe remediation runs). */
export function outcomeFromMain(
  raw: any,
  network: Network,
  intervention: { kind: string; target: string | null },
) {
  if (!raw || typeof raw.verdict !== "string" || !raw.remediation)
    throw new LiveDataError("Main's outcome is not in the contract's form");
  if (!sectionData.remediation!(raw.remediation))
    throw new LiveDataError(`Main's outcome failed validation: ${errorsOf(sectionData.remediation!)}`);
  const hit = findTruth(raw);
  if (hit) throw new LiveDataError(`Main's outcome carries simulator truth before the reveal: ${hit}`);
  const runs = normaliseRemediation(
    raw.remediation,
    nodeRef,
    linkRef,
    new Set(network.links.map((l) => l.id)),
  );
  const key = `${intervention.kind}:${intervention.target === null ? "None" : intervention.target}`;
  const run = runs.get(key);
  if (!run) throw new LiveDataError(`Main's outcome has no run for ${key}`);
  return {
    verdict: raw.verdict,
    summary: raw.summary,
    label: raw.label,
    run,
    none: runs.get("none:None") ?? null,
  } as LiveOutcome;
}

export type LiveReveal = { revealed: Revealed; truthState: SimState; checks: Check[] };

/** Stage 4 (facilitator only): the reveal half, verified against the package commitment AND the truth commitment
 * received before the decision. A mismatch means the truth changed after the operator decided: refused. */
export async function revealFromFiles(
  op: LiveOperator,
  files: Files,
  nonce: string,
  truthCommitment: string,
): Promise<LiveReveal> {
  if (!files["truth.json"]) throw new LiveDataError("the reveal has no truth section");
  if (!(await truthMatchesCommitment(files["truth.json"], nonce, truthCommitment)))
    throw new LiveDataError(
      "the revealed truth does not match the commitment Main published before the decision",
    );
  const supplied = Object.entries(bytesOf(files)).map(([name, bytes]) => ({ name, bytes }));
  const r = await verifyReveal(op, supplied);
  if (!r.ok) throw new LiveDataError(r.error, r.checks);
  const inc = op.incident;
  return {
    revealed: r.value.revealed,
    truthState: simFromTruth(r.value.sections.truth, inc.network, inc.time_s, "live"),
    checks: r.checks,
  };
}
