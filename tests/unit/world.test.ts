import { describe, expect, it } from "vitest";
import { verifyOperatorFiles } from "../../src/contract/verify";
import { computeLayout } from "../../src/scene/layout";
import { scatter, worldPlan } from "../../src/scene/world";
import { PKG, REGISTRY, readDir } from "./helpers";

const load = async () => {
  const r = await verifyOperatorFiles(readDir(`${PKG}/operator`), REGISTRY, "incident-b");
  if (!r.ok) throw new Error(r.error);
  const net = r.value.incident.network;
  const L = computeLayout(net);
  return { net, L, plan: worldPlan(net, L) };
};
const segDist = (x: number, z: number, a: number[], b: number[]) => {
  const dx = b[0]! - a[0]!,
    dz = b[2]! - a[2]!;
  const L = dx * dx + dz * dz;
  const t = L > 0 ? Math.max(0, Math.min(1, ((x - a[0]!) * dx + (z - a[2]!) * dz) / L)) : 0;
  return Math.hypot(x - a[0]! - t * dx, z - a[2]! - t * dz);
};

describe("illustrative surroundings", () => {
  it("places the structures at the network's own components only", async () => {
    const { net, plan } = await load();
    expect(plan.pumps.map((p) => p.ref)).toEqual(
      net.links.filter((l) => l.type === "pump").map((l) => l.ref),
    );
    expect(plan.tanks.map((p) => p.ref)).toEqual(
      net.nodes.filter((n) => n.type === "tank").map((n) => n.ref),
    );
    expect(plan.reservoirs.map((p) => p.ref)).toEqual(
      net.nodes.filter((n) => n.type === "reservoir").map((n) => n.ref),
    );
    expect(plan.junctions).toHaveLength(net.nodes.filter((n) => n.type === "junction").length);
  });
  it("keeps buildings and trees off the mains and the components, the same way every time", async () => {
    const { L, plan } = await load();
    const a = scatter(plan, L.groundAt, { buildings: 80, trees: 200 });
    expect(scatter(plan, L.groundAt, { buildings: 80, trees: 200 })).toEqual(a);
    expect(a.buildings.length).toBeGreaterThan(20);
    for (const b of a.buildings) {
      const half = Math.hypot(b.w, b.d) / 2;
      for (const [p, q, rad] of plan.runs) expect(segDist(b.x, b.z, p, q)).toBeGreaterThan(half + rad);
      for (const n of [...plan.junctions, ...plan.tanks, ...plan.reservoirs])
        expect(Math.hypot(n.at[0] - b.x, n.at[2] - b.z)).toBeGreaterThan(half + 3);
    }
    for (const t of a.trees)
      for (const [p, q, rad] of plan.runs) expect(segDist(t.x, t.z, p, q)).toBeGreaterThan(rad);
  });
});
