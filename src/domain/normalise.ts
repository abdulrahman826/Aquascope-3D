/* Raw (already verified) Core section payloads -> domain model. Nothing is invented: missing stays null; units are attached
 * from the section envelopes; every value keeps its section + JSON pointer. */
import { DamageError, parseDamageTruth } from "../damage/record";
import {
  CHOICES,
  linkRef,
  nodeRef,
  type ChoiceId,
  type ComponentRef,
  type Intervention,
  type Network,
  type OperatorIncident,
  type Provenance,
  type Revealed,
  type Series,
  type Timeline,
  type PressureUnit,
} from "./types";

/* eslint-disable @typescript-eslint/no-explicit-any -- raw payloads are schema-validated before reaching this module */
type Env = { section: string; sources: { kind: string; name: string }[]; data: any };
export class NormaliseError extends Error {}

const prov = (section: string, pointer: string, source: string): Provenance => ({ section, pointer, source });
const esc = (k: string) => k.replace(/~/g, "~0").replace(/\//g, "~1");

/** Mirrors Core's simulation.valid_locations (c569ccc): which event classes are located on links vs nodes. */
export function locationKind(eventClass: string, family: string): "link" | "node" | null {
  if (["abrupt_leak", "incipient_leak", "valve_disturbance", "pump_disturbance"].includes(eventClass))
    return "link";
  // Core's sensor family is exactly its four sensor_* classes (config.CLASS_FAMILY); callers do not always pass family
  if (family === "sensor" || eventClass.startsWith("sensor_") || eventClass === "demand_anomaly")
    return "node";
  return null;
}

export class RefResolver {
  private nodes: Set<string>;
  private links: Set<string>;
  constructor(net: { nodes: { id: string }[]; links: { id: string }[] }) {
    this.nodes = new Set(net.nodes.map((n) => n.id));
    this.links = new Set(net.links.map((l) => l.id));
  }
  node(id: string, where: string): ComponentRef {
    if (!this.nodes.has(id)) throw new NormaliseError(`${where}: node ${id} not in network`);
    return nodeRef(id);
  }
  link(id: string, where: string): ComponentRef {
    if (!this.links.has(id)) throw new NormaliseError(`${where}: link ${id} not in network`);
    return linkRef(id);
  }
  located(id: string, eventClass: string, family: string, where: string): ComponentRef {
    const k = locationKind(eventClass, family);
    if (k === null) throw new NormaliseError(`${where}: no location kind known for ${eventClass}`);
    return k === "link" ? this.link(id, where) : this.node(id, where);
  }
  intervention(iv: { kind: Intervention["kind"]; target: string | null }, where: string): Intervention {
    if (iv.kind === "none") return { kind: "none", target: null };
    if (iv.target === null) throw new NormaliseError(`${where}: ${iv.kind} without target`);
    return { kind: iv.kind, target: this.link(iv.target, where) };
  }
}

function seriesMap(
  section: string,
  base: string,
  raw: Record<string, (number | null)[]>,
  t: number[],
  toRef: (id: string) => ComponentRef,
  unit: Series["unit"],
  kind: Series["kind"],
  timeline: Timeline,
  source: string,
): Map<ComponentRef, Series> {
  const m = new Map<ComponentRef, Series>();
  for (const [id, v] of Object.entries(raw)) {
    if (v.length !== t.length)
      throw new NormaliseError(`${section}${base}/${id}: ${v.length} values for ${t.length} times`);
    m.set(toRef(id), { t_s: t, v, unit, kind, timeline, prov: prov(section, `${base}/${esc(id)}`, source) });
  }
  return m;
}

export type OperatorCore = {
  package_id: string;
  display_label: string;
  source: {
    aquascope_commit: string;
    commit_dirty: boolean;
    api_version: string;
    runtime: Record<string, string>;
  };
  reveal_commitment: { value: string };
};

export function normaliseOperator(
  core: OperatorCore,
  operatorRoot: string,
  s: Record<string, Env>,
): OperatorIncident {
  const net = s.network!.data,
    obs = s.observed!.data,
    nom = s.nominal!.data,
    dec = s.decisions!.data;
  const meas = s.measurement!.data.measurement;
  const R = new RefResolver(net);
  const pu: PressureUnit = pressureUnitOf(net.units);
  const network: Network = {
    networkId: net.network_id,
    layout: "schematic_not_to_scale",
    units: { ...net.units, pressure: pu },
    nodes: net.nodes.map((n: any, i: number) => ({
      ref: nodeRef(n.id),
      id: n.id,
      type: n.type,
      x: n.x,
      y: n.y,
      elevation_m: n.elevation_m,
      pressureSensor: n.pressure_sensor,
      prov: prov("network", `/data/nodes/${i}`, "GET /api/network"),
    })),
    links: net.links.map((l: any, i: number) => ({
      ref: linkRef(l.id),
      id: l.id,
      type: l.type,
      from: R.node(l.from, `link ${l.id}`),
      to: R.node(l.to, `link ${l.id}`),
      length_m: l.length_m,
      diameter_mm: l.diameter_mm,
      flowSensor: l.flow_sensor,
      prov: prov("network", `/data/links/${i}`, "GET /api/network"),
    })),
  };
  const time: number[] = obs.telemetry.time;
  for (let i = 1; i < time.length; i++)
    if (!(time[i]! > time[i - 1]!)) throw new NormaliseError("telemetry time not increasing");
  const tel = "GET /api/telemetry/{id}";
  const observed = {
    pressure: seriesMap(
      "observed",
      "/data/telemetry/pressure",
      obs.telemetry.pressure,
      time,
      (id) => R.node(id, "pressure sensor"),
      pu,
      "observed",
      "scenario_72h",
      tel,
    ),
    flow: seriesMap(
      "observed",
      "/data/telemetry/flow",
      obs.telemetry.flow,
      time,
      (id) => R.link(id, "flow sensor"),
      "L/s",
      "observed",
      "scenario_72h",
      tel,
    ),
  };
  const nominal = {
    pressure: seriesMap(
      "nominal",
      "/data/nominal_model/pressure",
      nom.nominal_model.pressure,
      time,
      (id) => R.node(id, "nominal"),
      pu,
      "nominal_model",
      "scenario_72h",
      tel,
    ),
    flow: seriesMap(
      "nominal",
      "/data/nominal_model/flow",
      nom.nominal_model.flow,
      time,
      (id) => R.link(id, "nominal"),
      "L/s",
      "nominal_model",
      "scenario_72h",
      tel,
    ),
  };
  for (const id of net.sensors.pressure)
    if (!observed.pressure.has(nodeRef(id)))
      throw new NormaliseError(`no telemetry for pressure sensor ${id}`);
  for (const id of net.sensors.flow)
    if (!observed.flow.has(linkRef(id))) throw new NormaliseError(`no telemetry for flow sensor ${id}`);

  const d = dec.diagnosis,
    det = d.detection;
  if (det.score.length !== time.length - 1)
    throw new NormaliseError(
      `detector has ${det.score.length} scores for ${time.length} samples (expected one fewer)`,
    );
  const diagnosis: OperatorIncident["diagnosis"] = {
    status: d.status,
    reason: d.reason,
    approach: d.approach,
    probabilitySemantics: d.probability_type,
    threshold: d.threshold,
    disclaimer: d.disclaimer,
    hypotheses: d.hypotheses.map((h: any, i: number) => ({
      eventClass: h.event_class,
      label: h.label,
      family: h.family,
      classProbability: h.probability,
      locations: h.candidate_locations.map((loc: string) =>
        R.located(loc, h.event_class, h.family, `diagnosis hypothesis ${i}`),
      ),
      supporting: h.supporting_evidence,
      contradicting: h.contradicting_evidence,
    })),
    detector: {
      score: {
        t_s: time.slice(0, det.score.length),
        v: det.score,
        unit: "sigma",
        kind: "detector_score",
        timeline: "scenario_72h",
        prov: prov("decisions", "/data/diagnosis/detection/score", "POST /api/diagnosis/{id}"),
      },
      threshold: det.threshold,
      alarm: det.alarm,
      firstAlarm_s: det.first_alarm_time,
      alarmEpisodes: det.n_alarm_episodes,
      unscoredFinalSample_s: time.length > det.score.length ? time[time.length - 1]! : null,
      referencePeriod_s: obs.reference_period_s,
    },
    prov: prov("decisions", "/data/diagnosis", "POST /api/diagnosis/{id}"),
  };
  const inv = dec.investigation;
  const investigation: OperatorIncident["investigation"] = {
    method: inv.method,
    explanation: inv.explanation,
    limitations: inv.limitations,
    measurementWindow: inv.measurement_window,
    gaugeNoise_m: inv.gauge_noise_std_m,
    recommended:
      inv.recommended_node === null ? null : R.node(inv.recommended_node, "investigation.recommended_node"),
    pair: inv.hypotheses.map((h: any, i: number) => ({
      rank: h.rank,
      description: h.description,
      pairProbability: h.probability,
      eventClass: h.event_class,
      location:
        h.location === null
          ? null
          : R.located(h.location, h.event_class, "", `investigation hypothesis ${i}`),
    })),
    candidates: inv.candidates.map((c: any) => ({
      node: R.node(c.node, "investigation candidate"),
      monitored: c.monitored,
      h1_m: c.predicted_h1_m,
      h2_m: c.predicted_h2_m,
      difference_m: c.difference_m,
      uncertainty_m: c.uncertainty_m,
      separation: c.separation,
      pCorrectSingleReading: c.p_correct_single_reading,
    })),
    prov: prov("decisions", "/data/investigation", "POST /api/investigation/{id}"),
  };
  // Core issues a warning exactly when the reading fits neither leading explanation (investigation.py). A package that
  // breaks this would make the UI show "no warning" for an inconsistent reading, so it is rejected.
  // No measurement exists when Core's investigation recommended no gauge: then the measurement route was never called.
  let measurement: OperatorIncident["measurement"] = null;
  if (meas === null) {
    if (investigation.recommended !== null)
      throw new NormaliseError("investigation recommends a gauge but the package has no measurement");
  } else {
    if (meas.warning !== null && String(meas.warning).trim() === "")
      throw new NormaliseError("measurement warning is present but empty");
    if (meas.consistent_with_a_hypothesis !== (meas.warning === null))
      throw new NormaliseError(
        meas.warning === null
          ? "measurement fits neither explanation but carries no warning"
          : "measurement carries a warning but is marked consistent",
      );
    measurement = {
      node: R.node(meas.node, "measurement.node"),
      reading_m: meas.reading_m,
      origin: "simulated",
      h1_m: meas.predicted_h1_m,
      h2_m: meas.predicted_h2_m,
      posterior: meas.posterior,
      zScores: meas.z_scores,
      consistent: meas.consistent_with_a_hypothesis,
      warning: meas.warning,
      note: meas.note,
      resolvedTo: meas.resolved_to,
      prov: prov("measurement", "/data/measurement", "POST /api/investigation/{id}/measure"),
    };
    if (!investigation.candidates.some((c) => c.node === measurement!.node))
      throw new NormaliseError(`measurement node ${meas.node} is not an investigation candidate`);
  }
  const c = dec.confirmation;
  const confirmation: OperatorIncident["confirmation"] = {
    status: c.status,
    eventClass: c.event_class,
    probability: c.probability,
    reason: c.reason,
    route: c.route,
    location:
      c.location === null || c.event_class === null
        ? null
        : R.located(c.location, c.event_class, "", "confirmation.location"),
    alternatives:
      c.event_class === null
        ? []
        : c.alternative_locations.map((a: string) =>
            R.located(a, c.event_class, "", "confirmation.alternatives"),
          ),
    evidenceText: c.evidence,
    unlocked: c.hydraulic_interventions_unlocked,
    label: c.label,
    prov: prov("decisions", "/data/confirmation", "POST /api/remediation/{id}/confirm"),
  };
  const p = dec.plan;
  const tgt = (kind: string, t: string | null, where: string) =>
    kind === "none" || t === null ? null : R.link(t, where);
  const plan: OperatorIncident["plan"] = {
    recommendation: {
      kind: p.recommendation.kind,
      reason: p.recommendation.reason,
      // Core gives a verdict only when it recommends an action (not for investigate_first / none)
      verdict: p.recommendation.verdict ?? null,
      target: tgt(p.recommendation.kind, p.recommendation.target, "plan.recommendation"),
    },
    ranked: p.ranked.map((r: any) => ({
      rank: r.rank ?? null,
      kind: r.kind,
      target: tgt(r.kind, r.target ?? null, "plan.ranked"),
      verdict: r.verdict ?? null,
      eligible: r.eligible ?? null,
    })),
    disclaimer: p.disclaimer,
    executionStatus: p.execution_status,
    prov: prov("decisions", "/data/plan", "POST /api/remediation/{id}/plan"),
  };
  const choices = Object.fromEntries(
    CHOICES.map((k) => {
      const ch = dec.choices[k];
      return [
        k,
        {
          policy: ch.policy,
          from: ch.intervention_from,
          intervention: R.intervention(ch.intervention, `choices.${k}`),
          prov: prov("decisions", `/data/choices/${k}`, ch.intervention_from),
        },
      ];
    }),
  ) as OperatorIncident["choices"];
  return {
    packageId: core.package_id,
    displayLabel: core.display_label,
    operatorRoot,
    revealCommitment: core.reveal_commitment.value,
    core: {
      commit: core.source.aquascope_commit,
      dirty: core.source.commit_dirty,
      apiVersion: core.source.api_version,
      runtime: core.source.runtime,
    },
    network,
    time_s: time,
    observed,
    nominal,
    diagnosis,
    investigation,
    measurement,
    confirmation,
    plan,
    choices,
  };
}

/** the pressure unit a package declares; anything but "psi" is the legacy "m" */
export const pressureUnitOf = (u: { pressure?: string } | undefined): PressureUnit =>
  u?.pressure === "psi" ? "psi" : "m";

const outcomeUnits = (pu: PressureUnit): Record<string, string | null> => ({
  actual_leak_flow_L_s: "L/s",
  actual_min_pressure_m: pu,
  actual_delivered_fraction: "fraction",
  actual_benefit: "m3",
  actual_tank_empty_samples: "samples",
  actual_negative_pressure_samples: "samples",
});
export const OUTCOME_FIELDS = [
  "resolved",
  "ineffective_or_harmful",
  "actual_passed_constraints",
  "actual_leak_flow_L_s",
  "actual_min_pressure_m",
  "actual_delivered_fraction",
  "actual_benefit",
  "actual_tank_empty_samples",
  "actual_negative_pressure_samples",
  "applicable",
  "acted",
] as const;

export function normaliseReveal(op: OperatorIncident, s: Record<string, Env>): Revealed {
  const R = new RefResolver({ nodes: op.network.nodes, links: op.network.links });
  const pu = op.network.units.pressure;
  const OUTCOME_UNITS = outcomeUnits(pu);
  const tr = s.truth!.data,
    gt = tr.ground_truth,
    ver = s.verification!.data.verification,
    cf = s.counterfactuals!.data;
  const hidden = seriesMap(
    "truth",
    "/data/hidden_state/pressure",
    tr.hidden_state.pressure,
    op.time_s,
    (id) => R.node(id, "hidden_state"),
    pu,
    "simulator_truth",
    "scenario_72h",
    "aquascope.api._get(id)['hidden_state']",
  );
  const vs = ver.series;
  const remSeries = (which: "with" | "without"): Series[] => {
    const r = vs[which],
      t = (r.time_h as number[]).map((h) => Math.round(h * 3600)); // exact: Core's hours are seconds/3600
    const mk = (k: string, unit: Series["unit"]): Series => ({
      t_s: t,
      v: r[k],
      unit,
      kind: "remediation_sim",
      timeline: "remediation_96h",
      prov: prov(
        "verification",
        `/data/verification/series/${which}/${k}`,
        "POST /api/remediation/{id}/verify",
      ),
    });
    return [
      mk("min_pressure_m", pu),
      mk("mean_pressure_m", pu),
      mk("leak_flow_L_s", "L/s"),
      mk("tank_volume_m3", "m3"),
    ];
  };
  const outcomes = Object.fromEntries(
    CHOICES.map((k: ChoiceId) => {
      const o = cf.outcomes[k];
      const iv = R.intervention(o.intervention, `counterfactuals.${k}`);
      if (iv.kind !== op.choices[k].intervention.kind || iv.target !== op.choices[k].intervention.target)
        throw new NormaliseError(
          `reveal outcome for ${k} is for a different intervention than the operator choice`,
        );
      return [
        k,
        {
          policy: o.policy,
          intervention: iv,
          crossChecked: cf.cross_check?.[k]?.matched === true,
          fields: OUTCOME_FIELDS.map((f) => ({
            field: f,
            value: o.outcome[f] ?? null,
            unit: OUTCOME_UNITS[f] ?? null,
            prov: prov(
              "counterfactuals",
              `/data/outcomes/${k}/outcome/${f}`,
              "TrueNetwork(spec).outcome(Intervention)",
            ),
          })),
        },
      ];
    }),
  ) as Revealed["outcomes"];
  return {
    scenarioId: tr.scenario_id,
    truth: {
      eventClass: gt.event_class,
      family: gt.family,
      start_s: gt.start_time,
      severity: gt.severity,
      physical: gt.physical_parameters,
      location:
        gt.location === null
          ? null
          : R.located(gt.location, gt.event_class, gt.family, "ground_truth.location"),
      prov: prov("truth", "/data/ground_truth", "GET /api/scenarios/{id}/ground_truth"),
    },
    hiddenPressure: hidden,
    damage: parseDamageSafely(tr.damage),
    verification: {
      applicable: ver.applicable,
      action: R.intervention(ver.action, "verification.action"),
      verdict: ver.actual_verdict,
      leakStopped: ver.leak_stopped,
      diagnosisMatchedTruth: ver.diagnosis_matched_truth,
      before: ver.before,
      after: ver.after,
      afterWithout: ver.after_without_intervention,
      label: ver.label,
      disclaimer: ver.disclaimer,
      series: vs
        ? {
            with: remSeries("with"),
            without: remSeries("without"),
            interventionTime_h: vs.intervention_time_h,
          }
        : null,
      prov: prov("verification", "/data/verification", "POST /api/remediation/{id}/verify"),
    },
    outcomes,
  };
}

function parseDamageSafely(x: unknown) {
  if (x === undefined || x === null) return null;
  try {
    return parseDamageTruth(x);
  } catch (e) {
    if (e instanceof DamageError) throw new NormaliseError(e.message);
    throw e;
  }
}
