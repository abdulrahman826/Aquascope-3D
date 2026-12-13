import { useEffect, useState } from "react";
import type { Network } from "../domain/types";
import { useScenario } from "./ScenarioContext";
import { loadLibrarySim, loadSimManifest, type SimState } from "./sim";

/** Core's model of the normal network (library/sim/nominal.json, hash-verified): expected flow in every pipe and
 * pressure at every junction over Core's 72 h time axis, with no fault. `active` = skip loading (a scenario supplies
 * its own copy). */
export function useNominal(network: Network, skip = false) {
  const { manifest } = useScenario();
  const [state, setState] = useState<{ sim: SimState | null; error: string | null }>({
    sim: null,
    error: null,
  });
  const cap = manifest?.capabilities as
    | ((typeof manifest & object)["capabilities"] & { sim_duration_s?: number; report_step_s?: number })
    | undefined;
  useEffect(() => {
    if (skip || !manifest || !cap?.sim_duration_s || !cap.report_step_s) return;
    const n = cap.sim_duration_s / cap.report_step_s + 1;
    let stop = false;
    loadSimManifest((u) => fetch(u, { cache: "no-store" }))
      .then((m) =>
        loadLibrarySim(m, {
          key: "nominal",
          time_s: Array.from({ length: n }, (_, i) => i * cap.report_step_s!),
          links: network.links.map((l) => l.id),
          junctions: network.nodes.filter((x) => x.type === "junction").map((x) => x.id),
          commit: manifest.aquascope_commit,
        }),
      )
      .then((sim) => !stop && setState({ sim, error: null }))
      .catch((e: Error) => !stop && setState({ sim: null, error: e.message }));
    return () => {
      stop = true;
    };
  }, [skip, manifest, cap, network]);
  return state;
}
