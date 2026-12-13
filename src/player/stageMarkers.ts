import type { ComponentRef, OperatorIncident } from "../domain/types";
import type { Marker } from "../scene/NetworkScene";
import type { Stage } from "./machine";

/** Scene markers for what Core produced at each investigation stage (model output and simulated measurement only). */
export function stageMarkers(inc: OperatorIncident, stage: Exclude<Stage, "decision">): Marker[] {
  const d = inc.diagnosis;
  switch (stage) {
    case "diagnosis": {
      const at = new Map<ComponentRef, string[]>(); // one marker per component, listing every hypothesis there
      d.hypotheses.forEach((h, i) =>
        h.locations.forEach((ref) => at.set(ref, [...(at.get(ref) ?? []), `H${i + 1}`])),
      );
      return [...at].map(([ref, hs]) => ({ ref, kind: "model" as const, label: hs.join(" ") }));
    }
    case "investigation":
      return inc.investigation.recommended
        ? [{ ref: inc.investigation.recommended, kind: "model", label: "recommended gauge" }]
        : [];
    case "measurement":
      return inc.measurement === null
        ? []
        : [
            {
              ref: inc.measurement.node,
              kind: "measure",
              label: `simulated ${inc.measurement.reading_m.toFixed(2)} m`,
            },
          ];
    case "confirmation":
      return inc.confirmation.location
        ? [{ ref: inc.confirmation.location, kind: "model", label: "confirmed (simulated)" }]
        : [];
  }
}
