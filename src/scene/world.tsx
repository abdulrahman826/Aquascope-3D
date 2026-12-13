import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { Network } from "../domain/types";
import { alongMain, LAYOUT, type Layout, type Vec3 } from "./layout";

/* Illustrative surroundings. Net1's coordinates are schematic, so nothing here is geography: the terrain follows the
 * buried junctions, roads run beside the mains, and the buildings and trees are placed by a fixed seed in the space
 * the network leaves free. Only the network (positions, connections, diameters, elevations) comes from Core. */

/** how the surroundings are drawn: full (infrastructure: open trenches over the mains), ghost (see-through ground:
 * underground and X-ray), none (schematic) */
export type WorldMode = "full" | "ghost" | "none";
/** side of the square ground, world units */
export const WORLD_SIZE = 240;

const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
/** plan distance from (x, z) to segment p–q */
function segDist(x: number, z: number, p: Vec3, q: Vec3) {
  const dx = q[0] - p[0],
    dz = q[2] - p[2];
  const L = dx * dx + dz * dz;
  const t = L > 0 ? Math.max(0, Math.min(1, ((x - p[0]) * dx + (z - p[2]) * dz) / L)) : 0;
  return Math.hypot(x - p[0] - t * dx, z - p[2] - t * dz);
}

/** The world's fixed features, from the network layout: where the pump station, the raised reservoir and the
 * elevated tank stand, and the plan runs of every link (vertical risers excluded). */
export function worldPlan(network: Network, layout: Layout) {
  const runs: [Vec3, Vec3, number][] = [];
  for (const l of network.links) {
    const g = layout.links.get(l.ref)!;
    for (const s of g.segs)
      if (Math.hypot(s.b[0] - s.a[0], s.b[2] - s.a[2]) > 0.5) runs.push([s.a, s.b, g.radius]);
  }
  const pumps = network.links
    .filter((l) => l.type === "pump")
    .map((l) => {
      const g = layout.links.get(l.ref)!;
      const s = g.segs[g.main]!;
      return {
        ref: l.ref,
        at: alongMain(g, 0.5),
        yaw: Math.atan2(-(s.b[2] - s.a[2]), s.b[0] - s.a[0]),
      };
    });
  const byType = (t: string) =>
    network.nodes.filter((n) => n.type === t).map((n) => ({ ref: n.ref, at: layout.nodes.get(n.ref)! }));
  return {
    runs,
    pumps,
    reservoirs: byType("reservoir"),
    tanks: byType("tank"),
    junctions: byType("junction"),
  };
}
export type WorldPlan = ReturnType<typeof worldPlan>;

/** Roads: parallel to each main, offset to one side, extended by `ext` so they meet at the corners. */
const ROAD = { off: 3.2, ext: 4.4, half: 2.3 };
function roadLines(plan: WorldPlan, ext: number) {
  return plan.runs.map(([a, b]) => {
    const dx = b[0] - a[0],
      dz = b[2] - a[2],
      L = Math.hypot(dx, dz);
    const ux = dx / L,
      uz = dz / L;
    const nx = -uz * ROAD.off,
      nz = ux * ROAD.off;
    return [
      [a[0] + nx - ux * ext, a[2] + nz - uz * ext],
      [b[0] + nx + ux * ext, b[2] + nz + uz * ext],
    ] as const;
  });
}

/** Ground texture (grass, roads beside the mains, pavements) and the trench mask (black = open trench over a main,
 * around chambers and the pump station; the reservoir embankment stays closed). */
function paint(plan: WorldPlan, px: number) {
  const W = WORLD_SIZE;
  const toPx = (v: number) => ((v + W / 2) / W) * px;
  const k = px / W;
  const col = document.createElement("canvas"),
    mask = document.createElement("canvas");
  col.width = col.height = mask.width = mask.height = px;
  const g = col.getContext("2d")!,
    m = mask.getContext("2d")!;
  const r = rng(7);
  g.fillStyle = "#4a5640";
  g.fillRect(0, 0, px, px);
  // grass variation: soft patches, then fine speckle
  for (let i = 0; i < 260; i++) {
    g.fillStyle = `rgba(${60 + r() * 40},${72 + r() * 34},${48 + r() * 22},0.25)`;
    g.beginPath();
    g.arc(r() * px, r() * px, (4 + r() * 18) * k, 0, Math.PI * 2);
    g.fill();
  }
  for (let i = 0; i < px * 6; i++) {
    g.fillStyle = r() > 0.5 ? "rgba(30,38,26,0.35)" : "rgba(120,130,96,0.18)";
    g.fillRect(r() * px, r() * px, 1.2, 1.2);
  }
  const stroke = (w: number, style: string, dash: number[] = [], roads = roadLines(plan, ROAD.ext)) => {
    g.strokeStyle = style;
    g.lineWidth = w * k;
    g.lineCap = "square";
    g.setLineDash(dash.map((d) => d * k));
    for (const [p, q] of roads) {
      g.beginPath();
      g.moveTo(toPx(p[0]), toPx(p[1]));
      g.lineTo(toPx(q[0]), toPx(q[1]));
      g.stroke();
    }
  };
  stroke(4.6, "#8a8780");
  stroke(3.4, "#33363a");
  // centre line stops short of the junctions
  stroke(0.14, "rgba(220,214,190,0.55)", [1.6, 1.8], roadLines(plan, -2.6));
  g.setLineDash([]);
  // gravel verge over each main
  g.lineCap = "round";
  for (const [a, b, rad] of plan.runs) {
    g.strokeStyle = "#6c6252";
    g.lineWidth = (rad * 2 + 2.2) * k;
    g.beginPath();
    g.moveTo(toPx(a[0]), toPx(a[2]));
    g.lineTo(toPx(b[0]), toPx(b[2]));
    g.stroke();
  }
  // trench mask
  m.fillStyle = "#fff";
  m.fillRect(0, 0, px, px);
  m.fillStyle = m.strokeStyle = "#000";
  m.lineCap = "butt";
  for (const [a, b, rad] of plan.runs) {
    m.lineWidth = (rad * 2 + 1.1) * k;
    m.beginPath();
    m.moveTo(toPx(a[0]), toPx(a[2]));
    m.lineTo(toPx(b[0]), toPx(b[2]));
    m.stroke();
  }
  for (const j of plan.junctions) m.fillRect(toPx(j.at[0] - 1.7), toPx(j.at[2] - 1.7), 3.4 * k, 3.4 * k);
  for (const p of plan.pumps) {
    // the dry well's opening (PUMP_PIT, turned with the pump)
    m.save();
    m.translate(toPx(p.at[0]), toPx(p.at[2]));
    m.rotate(-p.yaw);
    m.fillRect((-PUMP_PIT.x / 2) * k, (-PUMP_PIT.z / 2) * k, PUMP_PIT.x * k, PUMP_PIT.z * k);
    m.restore();
  }
  for (const t of plan.tanks) {
    m.beginPath();
    m.arc(toPx(t.at[0]), toPx(t.at[2]), 1.4 * k, 0, Math.PI * 2);
    m.fill();
  }
  m.fillStyle = "#fff";
  for (const rv of plan.reservoirs) {
    m.beginPath();
    m.arc(toPx(rv.at[0]), toPx(rv.at[2]), EMBANK.bottom * k, 0, Math.PI * 2);
    m.fill();
  }
  const mk = (c: HTMLCanvasElement, srgb: boolean) => {
    const t = new THREE.CanvasTexture(c);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  };
  return { map: mk(col, true), alpha: mk(mask, false) };
}

/** reservoir embankment: radii of the flat top and the toe */
const EMBANK = { top: 2.5, bottom: 3.4 };
/** pump station dry well opening at the scene's scale (tools/blender "pump_house" × 0.75) */
export const PUMP_PIT = { x: 3.5, z: 2.4, scale: 0.75 };

/** Buildings and trees, by seed, in the space the network and its roads leave free. */
export function scatter(
  plan: WorldPlan,
  groundAt: Layout["groundAt"],
  count: { buildings: number; trees: number },
) {
  const r = rng(42);
  const roads = roadLines(plan, ROAD.ext).map(
    ([p, q]) =>
      [
        [p[0], 0, p[1]],
        [q[0], 0, q[1]],
      ] as [Vec3, Vec3],
  );
  // free of the trenches, the roads (with pavement), and the structures, by `d` (half the object's size)
  const clear = (x: number, z: number, d: number) =>
    plan.runs.every(([a, b, rad]) => segDist(x, z, a, b) > d + rad + 1.4) &&
    roads.every(([a, b]) => segDist(x, z, a, b) > d + ROAD.half + 0.4) &&
    [...plan.junctions, ...plan.reservoirs, ...plan.tanks, ...plan.pumps.map((p) => ({ at: p.at }))].every(
      (n) => Math.hypot(n.at[0] - x, n.at[2] - z) > d + 4,
    );
  const H = WORLD_SIZE / 2 - 8;
  const buildings: {
    x: number;
    z: number;
    y: number;
    w: number;
    d: number;
    h: number;
    rot: number;
    tone: number;
  }[] = [];
  // the blocks between the mains first (dense, low), then the outskirts
  const ps = [...plan.junctions, ...plan.tanks, ...plan.reservoirs].map((n) => n.at);
  const bx = [Math.min(...ps.map((p) => p[0])) - 8, Math.max(...ps.map((p) => p[0])) + 8];
  const bz = [Math.min(...ps.map((p) => p[2])) - 8, Math.max(...ps.map((p) => p[2])) + 8];
  for (let i = 0; i < 6000 && buildings.length < count.buildings; i++) {
    const inner = i < 400;
    const x = inner ? bx[0]! + r() * (bx[1]! - bx[0]!) : (r() * 2 - 1) * H,
      z = inner ? bz[0]! + r() * (bz[1]! - bz[0]!) : (r() * 2 - 1) * H;
    const w = 2.0 + r() * 2.4,
      d = 2.0 + r() * 2.0;
    const far = Math.hypot(x, z);
    if (!clear(x, z, Math.hypot(w, d) / 2)) continue;
    if (
      buildings.some(
        (b) => Math.abs(b.x - x) < (b.w + w) / 2 + 0.9 && Math.abs(b.z - z) < (b.d + d) / 2 + 0.9,
      )
    )
      continue;
    const h = (inner ? 1.1 + r() * 1.3 : 1.4 + r() * 2.2) + (far > 45 ? r() * r() * 9 : 0);
    buildings.push({ x, z, y: groundAt(x, z) - 0.15, w, d, h, rot: r() < 0.5 ? 0 : Math.PI / 2, tone: r() });
  }
  const trees: { x: number; z: number; y: number; s: number }[] = [];
  for (let i = 0; i < 6000 && trees.length < count.trees; i++) {
    const x = (r() * 2 - 1) * H,
      z = (r() * 2 - 1) * H;
    if (!clear(x, z, 1.0)) continue;
    if (buildings.some((b) => Math.abs(b.x - x) < b.w / 2 + 0.9 && Math.abs(b.z - z) < b.d / 2 + 0.9))
      continue;
    trees.push({ x, z, y: groundAt(x, z), s: 0.7 + r() * 0.7 });
  }
  return { buildings, trees };
}

export function World({
  network,
  layout,
  mode,
  quality,
}: {
  network: Network;
  layout: Layout;
  mode: WorldMode;
  /** 0 low, 1 balanced, 2 high: texture size and how much is scattered */
  quality: 0 | 1 | 2;
}) {
  const plan = useMemo(() => worldPlan(network, layout), [network, layout]);
  const tex = useMemo(() => paint(plan, [1024, 2048, 2048][quality]!), [plan, quality]);
  const seg = [90, 140, 180][quality]!;

  // terrain: the plane displaced to the ground surface, with a gentle swell
  // far out so the horizon is not a flat edge
  const geos = useMemo(() => {
    const g = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, seg, seg);
    g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i),
        z = pos.getZ(i);
      let y = layout.groundAt(x, z);
      const far = THREE.MathUtils.smoothstep(Math.hypot(x, z), 55, 115);
      y += far * (2.2 * Math.sin(x * 0.045 + 1.3) * Math.cos(z * 0.038) + 1.4);
      pos.setY(i, y);
    }
    g.computeVertexNormals();
    const bed = g.clone();
    bed.translate(0, -LAYOUT.trenchDepth, 0);
    return { ground: g, bed };
  }, [layout, seg]);

  const counts = { buildings: [30, 60, 80][quality]!, trees: [90, 200, 280][quality]! };
  const things = useMemo(
    () => scatter(plan, layout.groundAt, counts),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- counts derive from quality
    [plan, layout, quality],
  );

  const mats = useMemo(
    () => ({
      ground: new THREE.MeshStandardMaterial({ map: tex.map, roughness: 0.97, metalness: 0 }),
      bed: new THREE.MeshStandardMaterial({ color: "#3b3127", roughness: 1, metalness: 0 }),
      wall: new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.82, metalness: 0.02 }),
      roof: new THREE.MeshStandardMaterial({ color: "#3e4246", roughness: 0.75, metalness: 0.1 }),
      leaf: new THREE.MeshStandardMaterial({ color: "#3f5a35", roughness: 0.9, flatShading: true }),
      trunk: new THREE.MeshStandardMaterial({ color: "#4a3a2c", roughness: 1 }),
      embank: new THREE.MeshStandardMaterial({ color: "#56603f", roughness: 0.95 }),
      steel: new THREE.MeshStandardMaterial({ color: "#8d959c", roughness: 0.45, metalness: 0.7 }),
    }),
    [tex],
  );
  const shapes = useMemo(() => {
    const box = new THREE.BoxGeometry(1, 1, 1);
    box.translate(0, 0.5, 0);
    const leaf = new THREE.IcosahedronGeometry(1, 1);
    leaf.scale(0.9, 1.25, 0.9);
    leaf.translate(0, 2.1, 0);
    const trunk = new THREE.CylinderGeometry(0.09, 0.13, 1.4, 6);
    trunk.translate(0, 0.7, 0);
    return { box, leaf, trunk };
  }, []);
  useLayoutEffect(
    () => () => {
      [tex.map, tex.alpha, ...Object.values(geos), ...Object.values(mats), ...Object.values(shapes)].forEach(
        (x) => x.dispose(),
      );
    },
    [tex, geos, mats, shapes],
  );

  // view mode: open trenches (alpha mask) in full; see-through ground in ghost
  useLayoutEffect(() => {
    const g = mats.ground;
    g.alphaMap = mode === "full" ? tex.alpha : null;
    g.alphaTest = mode === "full" ? 0.5 : 0;
    g.transparent = mode === "ghost";
    g.opacity = mode === "ghost" ? 0.3 : 1;
    g.depthWrite = mode !== "ghost";
    for (const m of [mats.wall, mats.roof, mats.leaf, mats.trunk]) {
      m.transparent = mode === "ghost";
      m.opacity = mode === "ghost" ? 0.22 : 1;
      m.depthWrite = mode !== "ghost";
    }
    for (const m of Object.values(mats)) m.needsUpdate = true;
  }, [mode, mats, tex]);

  const ims = {
    wall: useRef<THREE.InstancedMesh>(null),
    roof: useRef<THREE.InstancedMesh>(null),
    leaf: useRef<THREE.InstancedMesh>(null),
    trunk: useRef<THREE.InstancedMesh>(null),
  };
  useLayoutEffect(() => {
    const m = new THREE.Matrix4(),
      q = new THREE.Quaternion(),
      up = new THREE.Vector3(0, 1, 0),
      c = new THREE.Color();
    const put = (im: THREE.InstancedMesh | null, n: number, f: (i: number) => void) => {
      if (!im) return;
      for (let i = 0; i < n; i++) {
        f(i);
        im.setMatrixAt(i, m);
      }
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
    };
    const { buildings: B, trees: T } = things;
    put(ims.wall.current, B.length, (i) => {
      const b = B[i]!;
      m.compose(
        new THREE.Vector3(b.x, b.y, b.z),
        q.setFromAxisAngle(up, b.rot),
        new THREE.Vector3(b.w, b.h, b.d),
      );
      ims.wall.current!.setColorAt(
        i,
        c.setHSL(0.07 + b.tone * 0.05, 0.06 + b.tone * 0.06, 0.34 + b.tone * 0.12),
      );
    });
    if (ims.wall.current?.instanceColor) ims.wall.current.instanceColor.needsUpdate = true;
    put(ims.roof.current, B.length, (i) => {
      const b = B[i]!;
      m.compose(
        new THREE.Vector3(b.x, b.y + b.h, b.z),
        q.setFromAxisAngle(up, b.rot),
        new THREE.Vector3(b.w * 1.04, 0.16, b.d * 1.04),
      );
    });
    for (const im of [ims.leaf.current, ims.trunk.current])
      put(im, T.length, (i) => {
        const t = T[i]!;
        m.compose(new THREE.Vector3(t.x, t.y, t.z), q.identity(), new THREE.Vector3(t.s, t.s, t.s));
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refs are stable
  }, [things, mode]);
  const nB = things.buildings.length,
    nT = things.trees.length;

  if (mode === "none") return null;
  return (
    <group>
      <mesh
        geometry={geos.ground}
        material={mats.ground}
        receiveShadow
        renderOrder={mode === "ghost" ? 3 : 0}
      />
      {mode === "full" && <mesh geometry={geos.bed} material={mats.bed} receiveShadow />}
      <instancedMesh ref={ims.wall} args={[shapes.box, mats.wall, nB]} castShadow receiveShadow />
      <instancedMesh ref={ims.roof} args={[shapes.box, mats.roof, nB]} castShadow />
      <instancedMesh ref={ims.leaf} args={[shapes.leaf, mats.leaf, nT]} castShadow />
      <instancedMesh ref={ims.trunk} args={[shapes.trunk, mats.trunk, nT]} />
      {plan.reservoirs.map((rv) => (
        <Embankment
          key={rv.ref}
          at={rv.at}
          toe={layout.groundAt(rv.at[0], rv.at[2]) - 0.6}
          mat={mats.embank}
        />
      ))}
    </group>
  );
}

/** Raised earth embankment under a reservoir: a smooth turned profile from the flat top down to a rounded toe
 * below ground. Illustrative; Core gives the reservoir's head, not its structure. */
function Embankment({ at, toe, mat }: { at: Vec3; toe: number; mat: THREE.Material }) {
  const geo = useMemo(() => {
    const top = at[1] - 0.05;
    const pts: THREE.Vector2[] = [];
    for (let i = 12; i >= 0; i--) {
      const s = i / 12; // 1 at the toe, 0 at the crest: listed upwards so the faces point outwards
      const e = s * s * (3 - 2 * s);
      pts.push(new THREE.Vector2(EMBANK.top + (EMBANK.bottom - EMBANK.top) * s, top + (toe - top) * e));
    }
    pts.push(new THREE.Vector2(0, top));
    return new THREE.LatheGeometry(pts, 48);
  }, [at, toe]);
  useLayoutEffect(() => () => geo.dispose(), [geo]);
  return <mesh geometry={geo} position={[at[0], 0, at[2]]} material={mat} castShadow receiveShadow />;
}

/** Elevated tank: four steel legs with bracing rings from the ground to the tank floor (the riser runs up the
 * middle). Illustrative structure; Core gives the tank's elevation, not its geometry. */
export function TankTower({ at, ground, radius }: { at: Vec3; ground: number; radius: number }) {
  const h = at[1] - ground;
  const mat = useMemo(
    () => new THREE.MeshStandardMaterial({ color: "#7b858d", roughness: 0.5, metalness: 0.6 }),
    [],
  );
  useLayoutEffect(() => () => mat.dispose(), [mat]);
  if (h <= 0.3) return null;
  const legs: [number, number][] = [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ];
  return (
    <group position={[at[0], ground, at[2]]}>
      {legs.map(([sx, sz], i) => (
        <mesh key={i} position={[sx * radius * 0.7, h / 2, sz * radius * 0.7]} material={mat} castShadow>
          <cylinderGeometry args={[0.13, 0.17, h, 8]} />
        </mesh>
      ))}
      {[0.35, 0.7].map((f) => (
        <mesh
          key={f}
          position={[0, h * f, 0]}
          rotation={[Math.PI / 2, 0, Math.PI / 4]}
          material={mat}
          castShadow
        >
          <torusGeometry args={[radius * 0.99, 0.06, 6, 4]} />
        </mesh>
      ))}
      <mesh position={[0, 0.12, 0]} material={mat} receiveShadow>
        <boxGeometry args={[radius * 1.9, 0.24, radius * 1.9]} />
      </mesh>
    </group>
  );
}
