import { describe, expect, it } from "vitest";
import { computeLayout } from "../../src/scene/layout";
import { verifyOperatorFiles } from "../../src/contract/verify";
import { PKG, REGISTRY, readDir } from "./helpers";

describe("runtime layout from package data", () => {
  it("places every node and link of the imported network, and nothing else", async () => {
    const r = await verifyOperatorFiles(readDir(`${PKG}/operator`), REGISTRY, "primary-leak");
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
    const r = await verifyOperatorFiles(readDir(`${PKG}/operator`), REGISTRY, "primary-leak");
    if (!r.ok) throw new Error(r.error);
    expect(computeLayout(r.value.incident.network)).toEqual(computeLayout(r.value.incident.network));
  });
});
