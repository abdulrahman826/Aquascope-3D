import { describe, expect, it } from "vitest";
import { computeLayout } from "../../src/scene/layout";
import { verifyOperatorFiles } from "../../src/contract/verify";
import { PKG, REGISTRY, readDir } from "./helpers";

describe("runtime layout from package data", () => {
  it("places every node and link of the imported network, and nothing else", async () => {
    const r = await verifyOperatorFiles(readDir(`${PKG}/operator`), REGISTRY, "incident-c");
    if (!r.ok) throw new Error(r.error);
    const net = r.value.incident.network;
    const L = computeLayout(net);
    expect([...L.nodes.keys()].sort()).toEqual(net.nodes.map((n) => n.ref).sort());
    expect([...L.links.keys()].sort()).toEqual(net.links.map((l) => l.ref).sort());
    expect([...L.links.keys()].some((k) => k.includes("leak_pipe"))).toBe(false);
    for (const g of L.links.values()) expect(g.length).toBeGreaterThan(0);
    // the pump (link:9) connects the reservoir (node:9) to junction 10
    const pump = net.links.find((l) => l.ref === "link:9")!;
    expect([pump.from, pump.to]).toEqual(["node:9", "node:10"]);
    expect(L.links.get("link:9")!.a).toEqual(L.nodes.get("node:9"));
  });
  it("is deterministic and depends only on the network data", async () => {
    const r = await verifyOperatorFiles(readDir(`${PKG}/operator`), REGISTRY, "incident-c");
    if (!r.ok) throw new Error(r.error);
    const A = computeLayout(r.value.incident.network),
      B = computeLayout(r.value.incident.network);
    const { groundAt: ga, ...a } = A,
      { groundAt: gb, ...b } = B;
    expect(a).toEqual(b);
    for (const [x, z] of [
      [0, 0],
      [-30, 12],
      [40, -50],
    ] as const)
      expect(ga(x, z)).toBe(gb(x, z));
  });
  it("routes every link from its own `from` node to its own `to` node, without new connections", async () => {
    const r = await verifyOperatorFiles(readDir(`${PKG}/operator`), REGISTRY, "incident-c");
    if (!r.ok) throw new Error(r.error);
    const net = r.value.incident.network;
    const L = computeLayout(net);
    for (const l of net.links) {
      const g = L.links.get(l.ref)!;
      // path endpoints are exactly the two nodes Core connects, in Core's from → to order
      expect(g.segs[0]!.a).toEqual(L.nodes.get(l.from));
      expect(g.segs.at(-1)!.b).toEqual(L.nodes.get(l.to));
      // runs are continuous: each run's offset = path distance travelled so far (elbow arcs included)
      let off = 0;
      g.segs.forEach((s, i) => {
        expect(s.off).toBeCloseTo(off, 9);
        off += s.len + (g.elbows[i] ? (Math.PI / 2) * g.elbows[i]!.R : 0);
      });
      expect(off).toBeCloseTo(g.length, 9);
      expect(g.elbows.length).toBe(g.segs.length - 1);
    }
    // the tank riser (link:110, tank 2 → junction 12) and the pump link (reservoir 9 → junction 10) rise more than
    // LAYOUT.riserMin, so each is a vertical riser under the high node plus a horizontal run, joined by one elbow
    for (const ref of ["link:110", "link:9"] as const) {
      const g = L.links.get(ref)!;
      expect(g.segs).toHaveLength(2);
      const up = g.segs[0]!;
      expect(up.a[0]).toBeCloseTo(up.b[0], 9); // vertical: same plan position
      expect(up.a[2]).toBeCloseTo(up.b[2], 9);
      const run = g.segs[1]!;
      expect(run.a[1]).toBeCloseTo(run.b[1], 9); // horizontal
      const { d1, d2 } = g.elbows[0]!;
      expect(d1[0] * d2[0] + d1[1] * d2[1] + d1[2] * d2[2]).toBeCloseTo(0, 9); // a 90° bend
    }
    // ordinary pipes stay one straight run
    expect(L.links.get("link:22")!.segs).toHaveLength(1);
  });
  it("puts the ground over the buried junctions everywhere in the network", async () => {
    const r = await verifyOperatorFiles(readDir(`${PKG}/operator`), REGISTRY, "incident-c");
    if (!r.ok) throw new Error(r.error);
    const net = r.value.incident.network;
    const L = computeLayout(net);
    for (const n of net.nodes.filter((x) => x.type === "junction")) {
      const p = L.nodes.get(n.ref)!;
      const g = L.groundAt(p[0], p[2]);
      expect(Number.isFinite(g)).toBe(true);
      // cover above the main, larger than the largest pipe radius
      expect(g - p[1]).toBeGreaterThan(0.6);
    }
  });
});
