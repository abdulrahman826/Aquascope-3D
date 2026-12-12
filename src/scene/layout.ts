import type { ComponentRef, Network } from "../domain/types";

/** Visual-only layout parameters. Declared in the on-screen legend; they are not engineering data. */
export const LAYOUT = {
  /** world units per schematic coordinate unit (Core coordinates are schematic, not to scale) */
  planScale: 0.8,
  /** world units per metre of elevation above the lowest node (exaggerated so elevation differences are visible) */
  elevationScale: 0.15,
  pipeRadiusBase: 0.12,
  /** visual radius per mm of nominal diameter */
  pipeRadiusPerMm: 0.0006,
  pumpRadius: 0.25,
} as const;

export type Vec3 = [number, number, number];
export type LinkGeom = { ref: ComponentRef; a: Vec3; b: Vec3; mid: Vec3; length: number; radius: number };
export type Layout = {
  nodes: Map<ComponentRef, Vec3>;
  links: Map<ComponentRef, LinkGeom>;
  extent: number;
  minElevation_m: number;
};

export function computeLayout(net: Network): Layout {
  const xs = net.nodes.map((n) => n.x),
    ys = net.nodes.map((n) => n.y),
    es = net.nodes.map((n) => n.elevation_m);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2,
    cy = (Math.min(...ys) + Math.max(...ys)) / 2,
    minE = Math.min(...es);
  const nodes = new Map<ComponentRef, Vec3>();
  for (const n of net.nodes)
    nodes.set(n.ref, [
      (n.x - cx) * LAYOUT.planScale,
      (n.elevation_m - minE) * LAYOUT.elevationScale,
      -(n.y - cy) * LAYOUT.planScale,
    ]);
  const links = new Map<ComponentRef, LinkGeom>();
  for (const l of net.links) {
    const a = nodes.get(l.from)!,
      b = nodes.get(l.to)!;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const radius =
      l.type === "pump"
        ? LAYOUT.pumpRadius
        : LAYOUT.pipeRadiusBase + (l.diameter_mm ?? 0) * LAYOUT.pipeRadiusPerMm;
    links.set(l.ref, {
      ref: l.ref,
      a,
      b,
      mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2],
      length,
      radius,
    });
  }
  const extent = Math.max(...[...nodes.values()].map((p) => Math.hypot(p[0], p[2])));
  return { nodes, links, extent, minElevation_m: minE };
}
