import type { DamageTruth } from "../damage/record";
/** AquaScope 3D domain model (Blueprint v0.3.1 §1). Raw Core IDs are never used as global identifiers. */
export type ComponentRef = `node:${string}` | `link:${string}`;
export const nodeRef = (id: string): ComponentRef => `node:${id}`;
export const linkRef = (id: string): ComponentRef => `link:${id}`;

/** Where a value came from: package section + JSON pointer into that section file, plus Core's route/function. */
export type Provenance = { section: string; pointer: string; source: string };

export type Visibility = "reference" | "observed" | "model_output" | "simulator_truth" | "evaluation";

/** The 72 h scenario simulation and the 0–96 h remediation simulation are different timelines; never combined. */
export type Timeline = "scenario_72h" | "remediation_96h";

/** Core reports node pressure in the unit named by each package's `units.pressure`: Net1 exports are psi (EPANET's native
 * unit under SI flow units), older exports say "m" for the same numbers. Never assume metres. */
export type PressureUnit = "m" | "psi";

export type Series = {
  t_s: number[];
  v: (number | null)[];
  unit: PressureUnit | "L/s" | "sigma" | "m3";
  timeline: Timeline;
  kind: "observed" | "nominal_model" | "detector_score" | "simulator_truth" | "remediation_sim";
  prov: Provenance;
};

export type NetworkNode = {
  ref: ComponentRef;
  id: string;
  type: "junction" | "reservoir" | "tank";
  x: number;
  y: number;
  elevation_m: number;
  pressureSensor: boolean;
  prov: Provenance;
};
export type NetworkLink = {
  ref: ComponentRef;
  id: string;
  type: "pipe" | "pump";
  from: ComponentRef;
  to: ComponentRef;
  length_m: number;
  diameter_mm: number | null;
  flowSensor: boolean;
  prov: Provenance;
};
/** A component that exists only in a Core computation (e.g. the remediation simulator's leak_pipe_<id>). Never drawn. */
export type DerivedComponent = { ref: ComponentRef; id: string; derived: true; source: string };

export type Network = {
  networkId: string;
  layout: "schematic_not_to_scale";
  nodes: NetworkNode[];
  links: NetworkLink[];
  units: { length: "m"; pressure: PressureUnit; flow: "L/s" };
};

export type ChoiceId = "act_now" | "investigate" | "abstain";
export const CHOICES: readonly ChoiceId[] = ["act_now", "investigate", "abstain"];
export type Intervention = {
  kind: "none" | "isolate_pipe" | "restore_valve" | "restore_pump";
  target: ComponentRef | null;
};

export type Hypothesis = {
  eventClass: string;
  label: string;
  family: string;
  /** Diagnosis CLASS probability (temperature-scaled; semantics in Diagnosis.probabilitySemantics). */
  classProbability: number;
  locations: ComponentRef[];
  supporting: string[];
  contradicting: string[];
};

export type Diagnosis = {
  status: "CONFIDENT" | "AMBIGUOUS_DIAGNOSIS" | "INSUFFICIENT_EVIDENCE";
  reason: string;
  approach: string;
  probabilitySemantics: string;
  threshold: number;
  hypotheses: Hypothesis[];
  disclaimer: string;
  detector: {
    /** score[i] belongs to time[i] for i = 0…143; the final (145th) sample has no score. Never padded. */
    score: Series;
    threshold: number;
    alarm: boolean;
    firstAlarm_s: number | null;
    alarmEpisodes: number;
    unscoredFinalSample_s: number | null;
    referencePeriod_s: [number, number];
  };
  prov: Provenance;
};

export type Investigation = {
  method: string;
  recommended: ComponentRef | null;
  explanation: string;
  limitations: string[];
  measurementWindow: string;
  gaugeNoise_m: number;
  /** PAIR probability over the two leading explanations — not the diagnosis class probability. */
  pair: {
    rank: number;
    description: string;
    pairProbability: number;
    eventClass: string;
    location: ComponentRef | null;
  }[];
  candidates: {
    node: ComponentRef;
    monitored: boolean;
    h1_m: number;
    h2_m: number;
    difference_m: number;
    uncertainty_m: number;
    separation: number;
    pCorrectSingleReading: number;
  }[];
  prov: Provenance;
};

export type Measurement = {
  node: ComponentRef;
  reading_m: number;
  /** Simulated: hidden simulated network state plus gauge noise (Core's note). Never a field measurement. */
  origin: "simulated";
  h1_m: number;
  h2_m: number;
  posterior: { description: string; probability: number }[];
  zScores: number[];
  consistent: boolean;
  warning: string | null;
  note: string;
  resolvedTo: string | null;
  prov: Provenance;
};

export type Confirmation = {
  status: string;
  eventClass: string | null;
  location: ComponentRef | null;
  probability: number | null;
  reason: string;
  route: string;
  alternatives: ComponentRef[];
  /** Core's evidence strings, verbatim. The K-way posterior exists only here, as text; it is never parsed. */
  evidenceText: string[];
  unlocked: boolean;
  label: string;
  prov: Provenance;
};

export type PlanSummary = {
  recommendation: { kind: string; target: ComponentRef | null; reason: string; verdict: string | null };
  ranked: {
    rank: number | null;
    kind: string;
    target: ComponentRef | null;
    verdict: string | null;
    eligible: boolean | null;
  }[];
  disclaimer: string;
  executionStatus: string;
  prov: Provenance;
};

export type OperatorIncident = {
  packageId: string;
  displayLabel: string;
  operatorRoot: string;
  revealCommitment: string;
  core: { commit: string; dirty: boolean; apiVersion: string; runtime: Record<string, string> };
  network: Network;
  time_s: number[];
  observed: { pressure: Map<ComponentRef, Series>; flow: Map<ComponentRef, Series> };
  nominal: { pressure: Map<ComponentRef, Series>; flow: Map<ComponentRef, Series> };
  diagnosis: Diagnosis;
  investigation: Investigation;
  /** null when Core's investigation recommended no gauge (no measurement was taken) */
  measurement: Measurement | null;
  confirmation: Confirmation;
  plan: PlanSummary;
  choices: Record<ChoiceId, { policy: string; intervention: Intervention; from: string; prov: Provenance }>;
};

export type OutcomeField = {
  field: string;
  value: number | boolean | string | null;
  unit: string | null;
  prov: Provenance;
};
export type Revealed = {
  scenarioId: string;
  truth: {
    eventClass: string;
    family: string;
    location: ComponentRef | null;
    start_s: number | null;
    severity: number;
    physical: Record<string, unknown>;
    prov: Provenance;
  };
  hiddenPressure: Map<ComponentRef, Series>;
  /** Core's pipe damage record (reveal half only); null when the scenario has no pipe damage or Core sent none */
  damage: DamageTruth | null;
  verification: {
    applicable: boolean;
    action: Intervention;
    verdict: string | null;
    leakStopped: boolean | null;
    diagnosisMatchedTruth: boolean | null;
    before: Record<string, unknown> | null;
    after: Record<string, unknown> | null;
    afterWithout: Record<string, unknown> | null;
    series: { with: Series[]; without: Series[]; interventionTime_h: number } | null;
    label: string;
    disclaimer: string;
    prov: Provenance;
  };
  outcomes: Record<
    ChoiceId,
    { policy: string; intervention: Intervention; fields: OutcomeField[]; crossChecked: boolean }
  >;
};
