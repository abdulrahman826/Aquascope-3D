import type { ComponentRef, Intervention, Provenance } from "../domain/types";

/** One Core remediation simulation (0–96 h model, pressure-driven; series window 48–96 h) for one intervention. */
export type RemRun = {
  key: string;
  intervention: Intervention;
  applicable: boolean;
  error: string | null;
  /** TrueNetwork(spec).outcome(iv): Core's own outcome fields (resolved, ineffective_or_harmful, …) */
  outcome: Record<string, number | boolean | string | null>;
  /** metrics.evaluate: before / after / after_without_intervention / effect / verdict / warnings / checks */
  metrics: CoreMetrics | null;
  series: RemSeries | null;
  prov: Provenance;
};
export type WindowMetrics = {
  min_pressure_m: number | null;
  delivered_fraction: number | null;
  leak_flow_mean_L_s: number | null;
  demand_deficit_m3: number | null;
  tank_min_level_m: number | null;
  negative_pressure_samples?: number | null;
  tank_empty_samples?: number | null;
  junctions_below_min_service_pressure?: string[];
  [k: string]: unknown;
};
export type CoreMetrics = {
  before: WindowMetrics;
  after: WindowMetrics;
  after_without_intervention: WindowMetrics;
  effect_vs_no_intervention: Record<string, number | null>;
  passed_configured_constraints: boolean;
  verdict: string;
  warnings: string[];
  [k: string]: unknown;
};
export type RemSeries = {
  time_h: number[];
  pressure: Map<ComponentRef, number[]>;
  /** original network links only */
  flow: Map<ComponentRef, number[]>;
  /** Core's derived leak links (leak_pipe_<id>): part of the leak model, never drawn as network pipes */
  derived: { id: string; of: ComponentRef; v: number[] }[];
  leak: number[];
  tank_m3: number[];
  closed: ComponentRef[];
};

export type VerificationStatus = "resolved" | "not_resolved" | "unavailable";

/** Final result from Core's own outcome only. "Partially resolved" is never inferred: Core has no such state. */
export function verificationStatus(r: RemRun | null): { status: VerificationStatus; why: string } {
  if (!r) return { status: "unavailable", why: "No Core remediation result for this intervention." };
  if (!r.applicable)
    return {
      status: "unavailable",
      why: `Core could not apply this intervention: ${r.error ?? "not applicable"}`,
    };
  const res = r.outcome.resolved;
  if (res === true) return { status: "resolved", why: "Core's outcome: resolved = true." };
  if (res === false) return { status: "not_resolved", why: "Core's outcome: resolved = false." };
  return {
    status: "unavailable",
    why: "Core defines 'resolved' only for hydraulic faults (leaks, pump, throttled pipe); this fault has no hydraulic effect to resolve.",
  };
}

/* eslint-disable @typescript-eslint/no-explicit-any -- section data is schema-checked by the loader */
export function normaliseRemediation(
  data: any,
  nodeRef: (id: string) => ComponentRef,
  linkRef: (id: string) => ComponentRef,
  linkIds: Set<string>,
): Map<string, RemRun> {
  const out = new Map<string, RemRun>();
  for (const [key, e] of Object.entries<any>(data.interventions)) {
    const s = e.series;
    let series: RemSeries | null = null;
    if (s) {
      const flow = new Map<ComponentRef, number[]>();
      const derived: RemSeries["derived"] = [];
      for (const [id, v] of Object.entries<number[]>(s.flow_L_s)) {
        if (linkIds.has(id)) flow.set(linkRef(id), v);
        else if (id.startsWith("leak_pipe_")) derived.push({ id, of: linkRef(id.slice(10)), v });
        else throw new Error(`remediation series names unknown link ${id}`);
      }
      series = {
        time_h: s.time_h,
        pressure: new Map(Object.entries<number[]>(s.pressure_m).map(([id, v]) => [nodeRef(id), v])),
        flow,
        derived,
        leak: s.leak_flow_L_s,
        tank_m3: s.tank_volume_m3,
        closed: (s.closed_links as string[]).filter((l) => linkIds.has(l)).map(linkRef),
      };
      for (const v of [...series.pressure.values(), ...series.flow.values(), series.leak, series.tank_m3])
        if (v.length !== series.time_h.length)
          throw new Error(`${key}: series length differs from its time axis`);
    }
    out.set(key, {
      key,
      intervention: {
        kind: e.intervention.kind,
        target: e.intervention.target === null ? null : linkRef(e.intervention.target),
      },
      applicable: e.applicable,
      error: e.error,
      outcome: e.outcome,
      metrics: e.metrics ?? null,
      series,
      prov: {
        section: "remediation",
        pointer: `/data/interventions/${key}`,
        source: "aquascope.remediation.simulate.run + metrics.evaluate + TrueNetwork.outcome",
      },
    });
  }
  return out;
}
