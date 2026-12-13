import type { ComponentRef, Network } from "../domain/types";

/** Visual-only layout parameters. Declared in the on-screen legend; they are not engineering data. */
export const LAYOUT = {
  /** world units per schematic coordinate unit (Core coordinates are schematic, not to scale) */
  planScale: 0.8,
  /** world units per metre of elevation above the lowest node (exaggerated so elevation differences are visible) */
  elevationScale: 0.15,
  pipeRadiusBase: 0.16,
  /** visual radius per mm of nominal diameter */
  pipeRadiusPerMm: 0.0011,
  /** suction/discharge pipe of the pump link (Core gives the pump no diameter) */
  pumpRadius: 0.42,
  /** a link rising more than this (world units) is drawn as a horizontal run plus a vertical riser under the higher
   * end, joined by an elbow, instead of a sloping stick */
  riserMin: 2,
  /** elbow bend radius in pipe radii (matches tools/blender/build_assets.py "elbow") */
  bendRadii: 2.5,
  /** ground surface above the pipe centreline: the network is buried */
  cover: 1.0,
  /** trench bed below the ground surface */
  trenchDepth: 1.75,
} as const;

export type Vec3 = [number, number, number];
/** One straight run of a link. `off` = path distance from the link's `from` end to this run's start, so water
 * advected along consecutive runs stays continuous. */
export type Segment = { a: Vec3; b: Vec3; len: number; off: number };
/** 90° bend at `corner` between incoming direction d1 and outgoing d2, bend radius R. */
export type Elbow = { corner: Vec3; d1: Vec3; d2: Vec3; R: number };
export type LinkGeom = {
  ref: ComponentRef;
  /** node positions of from / to (the path always runs from → to, so Core's flow sign keeps its meaning) */
  a: Vec3;
  b: Vec3;
  /** midpoint of the main (longest) run: leak, flow meter and label position */
  mid: Vec3;
  /** total path length */
  length: number;
  radius: number;
  segs: Segment[];
  elbows: Elbow[];
  /** index of the longest run */
  main: number;
};
export type Layout = {
  nodes: Map<ComponentRef, Vec3>;
  links: Map<ComponentRef, LinkGeom>;
  extent: number;
  minElevation_m: number;
  /** ground surface height at a plan position (illustrative terrain: follows the buried junctions) */
  groundAt: (x: number, z: number) => number;
};

const sub = (p: Vec3, q: Vec3): Vec3 => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
const add = (p: Vec3, q: Vec3, k = 1): Vec3 => [p[0] + q[0] * k, p[1] + q[1] * k, p[2] + q[2] * k];
const norm = (p: Vec3): Vec3 => {
  const l = Math.hypot(...p) || 1;
  return [p[0] / l, p[1] / l, p[2] / l];
};
export const lerp3 = (p: Vec3, q: Vec3, t: number): Vec3 => [
  p[0] + (q[0] - p[0]) * t,
  p[1] + (q[1] - p[1]) * t,
  p[2] + (q[2] - p[2]) * t,
];

/** Path of one link from its `from` node to its `to` node. Topology is untouched: the path starts and ends at the
 * two nodes Core connects; only the drawn route between them changes (riser + elbow when the rise is large). */
export function linkPath(
  a: Vec3,
  b: Vec3,
  radius: number,
): Pick<LinkGeom, "segs" | "elbows" | "main" | "length"> {
  const dy = b[1] - a[1];
  if (Math.abs(dy) <= LAYOUT.riserMin) {
    const len = Math.hypot(...sub(b, a));
    return { segs: [{ a, b, len, off: 0 }], elbows: [], main: 0, length: len };
  }
  // corner directly below the higher node, at the lower node's height
  const corner: Vec3 = dy > 0 ? [b[0], a[1], b[2]] : [a[0], b[1], a[2]];
  const d1 = norm(sub(corner, a)),
    d2 = norm(sub(b, corner));
  const R = Math.min(
    radius * LAYOUT.bendRadii,
    Math.hypot(...sub(corner, a)) * 0.45,
    Math.hypot(...sub(b, corner)) * 0.45,
  );
  const e1 = add(corner, d1, -R),
    s2 = add(corner, d2, R);
  const l1 = Math.hypot(...sub(e1, a)),
    l2 = Math.hypot(...sub(b, s2)),
    arc = (Math.PI / 2) * R;
  return {
    segs: [
      { a, b: e1, len: l1, off: 0 },
      { a: s2, b, len: l2, off: l1 + arc },
    ],
    elbows: [{ corner, d1, d2, R }],
    main: l1 >= l2 ? 0 : 1,
    length: l1 + arc + l2,
  };
}

/** point at fraction t along a link's main run */
export const alongMain = (g: LinkGeom, t: number): Vec3 => lerp3(g.segs[g.main]!.a, g.segs[g.main]!.b, t);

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
    const radius =
      l.type === "pump"
        ? LAYOUT.pumpRadius
        : LAYOUT.pipeRadiusBase + (l.diameter_mm ?? 0) * LAYOUT.pipeRadiusPerMm;
    const p = linkPath(a, b, radius);
    const g: LinkGeom = { ref: l.ref, a, b, radius, ...p, mid: [0, 0, 0] };
    g.mid = alongMain(g, 0.5);
    links.set(l.ref, g);
  }
  const extent = Math.max(...[...nodes.values()].map((p) => Math.hypot(p[0], p[2])));

  // ground: inverse-distance blend of the junction heights (the buried mains), plus the cover over them
  const js = net.nodes.filter((n) => n.type === "junction").map((n) => nodes.get(n.ref)!);
  const groundAt = (x: number, z: number) => {
    let w = 0,
      h = 0;
    for (const p of js) {
      const d2 = (p[0] - x) ** 2 + (p[2] - z) ** 2 + 4;
      const k = 1 / (d2 * d2);
      w += k;
      h += k * p[1];
    }
    return h / w + LAYOUT.cover;
  };
  return { nodes, links, extent, minElevation_m: minE, groundAt };
}
