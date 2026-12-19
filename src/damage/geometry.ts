import type { DamageRecord } from "./record";

/** Parametric damage geometry for ONE pipe segment, derived only from the Core record and the pipe's diameter. Units: metres.
 * It is a visual representation: the EPANET emitter stays Core's hydraulic truth, and this never feeds a hydraulic result. */
export type DamageShape =
  | { kind: "none"; reason: string }
  | {
      kind: "band";
      type: "longitudinal" | "transverse";
      yM: number;
      heightM: number;
      thetaStart: number;
      thetaLength: number;
      widthDrawnMm: number;
      exaggerated: boolean;
    }
  | {
      kind: "opening";
      type: "burst" | "unclassified";
      yM: number;
      thetaCentre: number;
      majorM: number;
      minorM: number;
    };

export type PipeFrame = { radiusM: number; segmentM: number };
const MIN_VISIBLE_FRACTION = 0.012; // a crack thinner than 1.2% of the diameter is drawn at that width (and flagged)

/** The pipe is drawn as a segment around the damage: real pipes run for hundreds of metres, which cannot be inspected at crack scale. */
export function pipeFrame(diameterMm: number): PipeFrame {
  return { radiusM: diameterMm / 2000, segmentM: Math.min(8 * (diameterMm / 1000), 4) };
}

/** Unit vector (world) from the pipe axis towards the damage, for the drawn pipe: axis along X, theta 0 = +Z (crown of the
 * drawing), matching PipeDamage. The inspector starts the camera on this side so the damage is in view. */
export const outward = (deg: number): [number, number, number] => [0, Math.sin(rad(deg)), Math.cos(rad(deg))];

const rad = (deg: number) => (deg * Math.PI) / 180;

export function damageShape(rec: DamageRecord, diameterMm: number | null): DamageShape {
  if (rec.status !== "CONFIRMED_SIMULATED")
    return { kind: "none", reason: "not confirmed: no geometry is drawn for a hypothesis" };
  const D = diameterMm ?? rec.pipeDiameterMm;
  if (D === null) return { kind: "none", reason: "pipe diameter not in Core's data" };
  const { radiusM, segmentM } = pipeFrame(D);
  const yM = 0; // the damage is centred in the segment (Core's longitudinal position is a fraction of the whole pipe)
  const theta = rad(rec.circumferentialDeg.value ?? 0);
  const L = rec.lengthMm.value;
  const W = rec.widthMm.value;
  const A = rec.areaMm2.value;
  if (rec.damageType === "longitudinal_crack" || rec.damageType === "transverse_crack") {
    if (L === null || W === null) return { kind: "none", reason: "crack length or width not established" };
    const wDrawn = Math.max(W, MIN_VISIBLE_FRACTION * D);
    const lenM = Math.min(L / 1000, segmentM * 0.9);
    if (rec.damageType === "longitudinal_crack")
      return {
        kind: "band",
        type: "longitudinal",
        yM,
        heightM: lenM,
        thetaStart: theta - wDrawn / 1000 / radiusM / 2,
        thetaLength: wDrawn / 1000 / radiusM,
        widthDrawnMm: wDrawn,
        exaggerated: wDrawn > W,
      };
    const span = Math.min(L / 1000 / radiusM, 0.9 * 2 * Math.PI);
    return {
      kind: "band",
      type: "transverse",
      yM,
      heightM: wDrawn / 1000,
      thetaStart: theta - span / 2,
      thetaLength: span,
      widthDrawnMm: wDrawn,
      exaggerated: wDrawn > W,
    };
  }
  if (A === null) return { kind: "none", reason: "opening area not established" };
  if (rec.damageType === "burst" && L !== null && W !== null)
    return { kind: "opening", type: "burst", yM, thetaCentre: theta, majorM: L / 2000, minorM: W / 2000 };
  // area known, shape not: an equivalent circular opening of that exact area, labelled as such by the panel
  const r = Math.sqrt(A / Math.PI) / 1000;
  return {
    kind: "opening",
    type: rec.damageType === "burst" ? "burst" : "unclassified",
    yM,
    thetaCentre: theta,
    majorM: r,
    minorM: r,
  };
}

/** Parse the canonical pipe id from the URL hash: `#pipe/<id>`; null for anything else. Ids are opaque strings, never indices. */
export function pipeIdFromHash(hash: string): string | null {
  const m = /^#\/?pipe\/(.+)$/.exec(hash);
  if (!m) return null;
  try {
    const id = decodeURIComponent(m[1]!);
    return /^[A-Za-z0-9_.-]{1,32}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}
