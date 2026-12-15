import { linkRef, nodeRef, type ComponentRef, type Network, type Provenance } from "../domain/types";

/** A full hydraulic state over the 72 h scenario time axis: flow in every pipe and the pump, pressure at every junction.
 * Two sources, both from AquaScope Main's contract 2.0 sections (never computed here):
 *  - model_output: Main's nominal model of the NORMAL network (operator section `nominal`, data.full_state)
 *  - simulator_truth: the scenario's hidden true network (reveal section `truth`, data.hidden_state), shown only
 *    after the authorised reveal or, for the Scenario Library, on explicit request.
 * A simulation, never telemetry: what the instruments saw is the `observed` section. */
export type SimState = {
  key: string;
  kind: "simulator_truth" | "model_output";
  time_s: number[];
  flow: Map<ComponentRef, number[]>;
  pressure: Map<ComponentRef, number[]>;
  /** the leak's actual outflow (L/s) per sample, from Main; null when the scenario has no leak or Main gave none */
  leakFlow: number[] | null;
  prov: Provenance;
};

/* eslint-disable @typescript-eslint/no-explicit-any -- section data is schema-validated before it reaches here */
function build(
  key: string,
  kind: SimState["kind"],
  time_s: number[],
  flow: Record<string, any>,
  pressure: Record<string, any>,
  leak: any,
  network: Network,
  prov: Provenance,
): SimState {
  const need = (c: unknown, m: string) => {
    if (!c) throw new Error(`hydraulic state ${key}: ${m}`);
  };
  const n = time_s.length;
  const f = new Map<ComponentRef, number[]>();
  for (const l of network.links) {
    const v = flow?.[l.id];
    need(Array.isArray(v) && v.length === n && v.every(Number.isFinite), `no complete flow for link ${l.id}`);
    f.set(linkRef(l.id), v);
  }
  const p = new Map<ComponentRef, number[]>();
  for (const j of network.nodes.filter((x) => x.type === "junction")) {
    const v = pressure?.[j.id];
    need(Array.isArray(v) && v.length === n, `no pressure for junction ${j.id}`);
    p.set(nodeRef(j.id), v);
  }
  const leakFlow = Array.isArray(leak) && leak.length === n && leak.every(Number.isFinite) ? leak : null;
  return { key, kind, time_s, flow: f, pressure: p, leakFlow, prov };
}

/** Main's nominal model (normal network) from the operator `nominal` section envelope. */
export function simFromNominal(nominalEnv: any, network: Network, time_s: number[]): SimState {
  const fs = nominalEnv?.data?.full_state;
  if (!fs) throw new Error("this package has no nominal full state (contract 2.0 nominal.data.full_state)");
  if (fs.time_s.length !== time_s.length || fs.time_s.some((t: number, i: number) => t !== time_s[i]))
    throw new Error("nominal full state is on another time axis");
  return build("nominal", "model_output", time_s, fs.flow_L_s, fs.pressure_m, null, network, {
    section: "nominal",
    pointer: "/data/full_state",
    source: fs.function ?? "aquascope.simulation.nominal()",
  });
}

/** The scenario's hidden true network from the reveal `truth` section envelope (simulator truth). */
export function simFromTruth(truthEnv: any, network: Network, time_s: number[], key: string): SimState {
  const hs = truthEnv?.data?.hidden_state;
  if (!hs?.flow)
    throw new Error("this reveal has no full flow state (contract 2.0 truth.data.hidden_state.flow)");
  return build(key, "simulator_truth", time_s, hs.flow, hs.pressure, hs.leak_flow_L_s, network, {
    section: "truth",
    pointer: "/data/hidden_state",
    source: "aquascope.simulation.run_scenario()['hidden_state']",
  });
}

/** Visual speed scale for one state: its largest |flow| over the whole run, so the same flow always looks the same. */
export const maxAbs = (s: SimState) => Math.max(0, ...[...s.flow.values()].flatMap((v) => v.map(Math.abs)));
