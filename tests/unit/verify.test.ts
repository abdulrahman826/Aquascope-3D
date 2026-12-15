import { describe, expect, it } from "vitest";
import {
  verifyOperatorFiles,
  verifyRevealFiles,
  type Result,
  type VerifiedOperator,
} from "../../src/contract/verify";
import { parseRegistry } from "../../src/contract/registry";
import { RefResolver } from "../../src/domain/normalise";
import { HAS_REVEAL, PKG, REGISTRY, enc, parse, readDir, repackOperator } from "./helpers";

const OP = readDir(`${PKG}/operator`);
const failedAt = (r: Result<unknown>) => r.checks.find((c) => c.status === "fail");
const expectFail = (r: Result<unknown>, id: string, re: RegExp) => {
  expect(r.ok).toBe(false);
  const f = failedAt(r)!;
  expect(f.id, f.detail).toBe(id);
  expect(f.detail).toMatch(re);
  // nothing after a failure is reported as passed
  const after = r.checks.slice(r.checks.indexOf(f) + 1);
  expect(after.every((c) => c.status === "not_run")).toBe(true);
};
const verifyOp = (files = OP, reg = REGISTRY) => verifyOperatorFiles(files, reg, "incident-c");

describe("operator verification (L0–L4)", () => {
  it("accepts the real package with every check passing", async () => {
    const r = await verifyOp();
    expect(r.ok, r.ok ? "" : r.error).toBe(true);
    expect(r.checks.every((c) => c.status === "pass")).toBe(true);
    expect(new Set(r.checks.map((c) => c.level))).toEqual(new Set(["L0", "L1", "L2", "L3", "L4"]));
  });
  it("L0: package not in registry / registry mismatch", async () => {
    expectFail(
      await verifyOperatorFiles(OP, REGISTRY, "other-package"),
      "op.registry",
      /not in the embedded registry/,
    );
    const reg = parseRegistry(`incident-c ${"0".repeat(64)} ${"0".repeat(64)}\n`);
    expectFail(await verifyOp(OP, reg), "op.registry", /not the registered/);
  });
  it("L0: modified section bytes, modified manifest, oversized file", async () => {
    const t = {
      ...OP,
      "observed.json": OP["observed.json"]!.map((b, i) => (i === 50 ? (b === 0x31 ? 0x32 : 0x31) : b)),
    };
    expectFail(await verifyOp(t), "op.hashes", /observed.json/);
    const m = {
      ...OP,
      "manifest.core.json": enc({ ...parse(OP["manifest.core.json"]!), display_label: "x" }),
    };
    expectFail(await verifyOp(m), "op.registry", /not the registered/);
    expectFail(
      await verifyOp({ ...OP, "big.json": new Uint8Array(20 * 1024 * 1024 + 1) }),
      "op.size",
      /exceeds/,
    );
  });
  it("L0: unexpected, missing and reserved files", async () => {
    expectFail(
      await verifyOp({ ...OP, "extra.json": enc({}) }),
      "op.fileset",
      /unexpected file\(s\): extra.json/,
    );
    const { ["nominal.json"]: _n, ...missing } = OP;
    void _n;
    expectFail(await verifyOp(missing), "op.fileset", /missing file\(s\): nominal.json/);
    expectFail(
      await verifyOp({ ...OP, "link.json": enc({}) }),
      "op.fileset",
      /unexpected file\(s\): link.json/,
    );
  });
  it("L1: non-canonical bytes (trailing newline, BOM, whitespace)", async () => {
    const nl = new Uint8Array([...OP["manifest.json"]!, 0x0a]);
    expectFail(await verifyOp({ ...OP, "manifest.json": nl }), "op.canonical", /manifest.json/);
    const bom = new Uint8Array([0xef, 0xbb, 0xbf, ...OP["network.json"]!]);
    expectFail(await verifyOp({ ...OP, "network.json": bom }), "op.canonical", /byte-order mark/);
  });
  it("L1: unknown major version is refused with a clear message", async () => {
    const { files, registry } = await repackOperator(OP, (_s, core) => (core.schema_version = "3.0.0"));
    expectFail(await verifyOp(files, registry), "op.manifest", /unsupported package version 3.0.0/);
  });
  it("L2: section schema violations and reveal-only visibility", async () => {
    let p = await repackOperator(OP, (s) => delete s["observed.json"].data.units);
    expectFail(await verifyOp(p.files, p.registry), "op.sections", /observed.json/);
    p = await repackOperator(OP, (s) => (s["decisions.json"].visibility = "simulator_truth"));
    expectFail(await verifyOp(p.files, p.registry), "op.sections", /reveal-only visibility/);
    p = await repackOperator(OP, (s) => (s["decisions.json"].data.diagnosis.hypotheses[0].probability = 1.5));
    expectFail(await verifyOp(p.files, p.registry), "op.sections", /probability/);
  });
  it("L3: truth keys or scenario identifiers in operator data are rejected", async () => {
    let p = await repackOperator(
      OP,
      (s) => (s["decisions.json"].data.diagnosis.scenario_id = "abrupt_leak-0123456789"),
    );
    expectFail(await verifyOp(p.files, p.registry), "op.redaction", /truth key "scenario_id"/);
    p = await repackOperator(OP, (s) => (s["decisions.json"].data.plan.ground_truth = { location: "121" }));
    expectFail(await verifyOp(p.files, p.registry), "op.redaction", /ground_truth/);
    p = await repackOperator(
      OP,
      (s) => (s["measurement.json"].data.measurement.note = "pump_disturbance-0123456789"),
    );
    expectFail(await verifyOp(p.files, p.registry), "op.redaction", /scenario-id-shaped/);
  });
  it("L4: cross-file references, series lengths, detector alignment, measurement candidate", async () => {
    let p = await repackOperator(OP, (s) => (s["measurement.json"].data.measurement.node = "9"));
    expectFail(await verifyOp(p.files, p.registry), "op.meaning", /not an investigation candidate/);
    p = await repackOperator(OP, (s) => s["observed.json"].data.telemetry.pressure["31"].pop());
    expectFail(await verifyOp(p.files, p.registry), "op.meaning", /144 values for 145 times/);
    p = await repackOperator(OP, (s) => s["decisions.json"].data.diagnosis.detection.score.push(0));
    expectFail(await verifyOp(p.files, p.registry), "op.meaning", /145 scores for 145 samples/);
    p = await repackOperator(
      OP,
      (s) => (s["decisions.json"].data.choices.act_now.intervention.target = "leak_pipe_999"),
    );
    expectFail(await verifyOp(p.files, p.registry), "op.meaning", /link leak_pipe_999 not in network/);
    p = await repackOperator(OP, (s) => (s["network.json"].data.links[0].to = "999"));
    expectFail(await verifyOp(p.files, p.registry), "op.meaning", /node 999 not in network/);
  });
});

describe("domain model", () => {
  it("keeps node:9 (reservoir) and link:9 (pump) distinct", async () => {
    const r = await verifyOp();
    if (!r.ok) throw new Error(r.error);
    const net = r.value.incident.network;
    const n9 = net.nodes.find((n) => n.ref === "node:9")!,
      l9 = net.links.find((l) => l.ref === "link:9")!;
    expect([n9.type, l9.type]).toEqual(["reservoir", "pump"]);
    expect(net.nodes.length + net.links.length).toBe(24);
    expect(new Set([...net.nodes, ...net.links].map((c) => c.ref)).size).toBe(24);
    expect(net.links.filter((l) => l.type === "pipe")).toHaveLength(12);
    expect(net.nodes.filter((n) => n.type === "junction")).toHaveLength(9);
  });
  it("derived components are not network links", () => {
    const R = new RefResolver({ nodes: [{ id: "9" }], links: [{ id: "121" }] });
    expect(() => R.link("leak_pipe_999", "x")).toThrow(/not in network/);
  });
  it("missing values stay null (never coerced to 0)", async () => {
    const p = await repackOperator(OP, (s) => (s["observed.json"].data.telemetry.pressure["31"][7] = null));
    const r = await verifyOp(p.files, p.registry);
    if (!r.ok) throw new Error(r.error);
    expect(r.value.incident.observed.pressure.get("node:31")!.v[7]).toBeNull();
  });
  it("detector keeps 144 scores aligned to the first 144 samples; final sample stays unscored", async () => {
    const r = await verifyOp();
    if (!r.ok) throw new Error(r.error);
    const d = r.value.incident.diagnosis.detector;
    expect(d.score.v).toHaveLength(144);
    expect(d.score.t_s).toEqual(r.value.incident.time_s.slice(0, 144));
    expect(d.unscoredFinalSample_s).toBe(72 * 3600);
  });
  it("diagnosis class probability and investigation pair probability are separate fields; K-way stays text", async () => {
    const r = await verifyOp();
    if (!r.ok) throw new Error(r.error);
    const i = r.value.incident;
    expect(i.diagnosis.hypotheses[0]!.classProbability).toBeCloseTo(
      parse(readDir(`${PKG}/operator`)["decisions.json"]!).data.diagnosis.hypotheses[0].probability,
      3,
    );
    expect(i.investigation.pair[0]!.pairProbability).not.toBe(i.diagnosis.hypotheses[0]!.classProbability);
    expect(i.confirmation.evidenceText.some((t) => t.startsWith("K-way posterior"))).toBe(true);
    expect(JSON.stringify(i.confirmation)).not.toMatch(/kway|k_way/i);
  });
  it("operator incident contains no reveal-only truth", async () => {
    const r = await verifyOp();
    if (!r.ok) throw new Error(r.error);
    const text = JSON.stringify(r.value.incident, (_k, v) => (v instanceof Map ? Object.fromEntries(v) : v));
    expect(text).not.toMatch(/abrupt_leak-[0-9a-f]{10}|ground_truth|hidden_state/);
  });
});

describe.runIf(HAS_REVEAL)("reveal verification (L5) — needs the local, git-ignored reveal", () => {
  // read lazily: a skipped describe still runs its body, and a clean checkout has no reveal
  const RV = HAS_REVEAL ? readDir(`${PKG}/reveal`) : {};
  const files = (o: Record<string, Uint8Array>) =>
    Object.entries(o).map(([name, bytes]) => ({ name, bytes }));
  const op = async (): Promise<VerifiedOperator> => {
    const r = await verifyOp();
    if (!r.ok) throw new Error(r.error);
    return r.value;
  };
  it("accepts the real reveal, with outcomes matching the operator choices", async () => {
    const r = await verifyRevealFiles(await op(), files(RV));
    expect(r.ok, r.ok ? "" : r.error).toBe(true);
    if (!r.ok) return;
    // expected truth and choices come from the package files themselves; the answer is never written in the repo
    expect(r.value.truth.location).toBe(`link:${parse(RV["truth.json"]!).data.ground_truth.location}`);
    const actNow = parse(readDir(`${PKG}/operator`)["decisions.json"]!).data.choices.act_now.intervention;
    expect(r.value.outcomes.act_now.intervention).toEqual({
      kind: actNow.kind,
      target: `link:${actNow.target}`,
    });
    const flow = r.value.outcomes.act_now.fields.find((f) => f.field === "actual_leak_flow_L_s")!;
    // expected value from the reveal file itself (never written in the repo); the commitment pins those bytes
    expect(flow.value).toBe(
      parse(RV["counterfactuals.json"]!).data.outcomes.act_now.outcome.actual_leak_flow_L_s,
    );
    expect(flow.prov.pointer).toBe("/data/outcomes/act_now/outcome/actual_leak_flow_L_s");
    expect([...r.value.hiddenPressure.keys()].sort()).toEqual(
      ["10", "11", "12", "13", "21", "22", "23", "31", "32"].map((i) => `node:${i}`).sort(),
    );
    expect(r.value.verification.series?.with[0]!.timeline).toBe("remediation_96h");
  });
  it("rejects a modified reveal section", async () => {
    const t = {
      ...RV,
      "truth.json": RV["truth.json"]!.map((b, i) => (i === 80 ? (b === 0x31 ? 0x32 : 0x31) : b)),
    };
    expectFail(await verifyRevealFiles(await op(), files(t)), "rv.hashes", /truth.json/);
  });
  it("rejects a reveal re-made with another nonce (does not match the commitment)", async () => {
    const t = {
      ...RV,
      "manifest.core.json": enc({ ...parse(RV["manifest.core.json"]!), nonce: "0".repeat(64) }),
    };
    expectFail(await verifyRevealFiles(await op(), files(t)), "rv.commitment", /not the one committed/);
  });
  it("rejects a reveal paired with a different operator package", async () => {
    const p = await repackOperator(
      readDir(`${PKG}/operator`),
      (_s, core) => (core.display_label = "Another incident"),
    );
    const r2 = await verifyOperatorFiles(p.files, p.registry, "incident-c");
    if (!r2.ok) throw new Error(r2.error);
    expectFail(await verifyRevealFiles(r2.value, files(RV)), "rv.link", /different operator package/);
  });
  it("rejects missing, extra, duplicate, path-like and oversized selections", async () => {
    const { ["evaluation.json"]: _e, ...missing } = RV;
    void _e;
    expectFail(
      await verifyRevealFiles(await op(), files(missing)),
      "rv.fileset",
      /missing file\(s\): evaluation.json/,
    );
    expectFail(
      await verifyRevealFiles(await op(), files({ ...RV, "notes.json": enc({}) })),
      "rv.fileset",
      /unexpected file\(s\): notes.json/,
    );
    expectFail(
      await verifyRevealFiles(await op(), [...files(RV), { name: "truth.json", bytes: RV["truth.json"]! }]),
      "rv.names",
      /selected twice/,
    );
    expectFail(
      await verifyRevealFiles(await op(), [...files(RV), { name: "../x.json", bytes: enc({}) }]),
      "rv.names",
      /illegal file name/,
    );
    expectFail(
      await verifyRevealFiles(await op(), [
        ...files(RV),
        { name: "x.json", bytes: new Uint8Array(20 * 1024 * 1024 + 1) },
      ]),
      "rv.size",
      /exceeds/,
    );
    expectFail(await verifyRevealFiles(await op(), []), "rv.names", /no files/);
  });
  it("rejects operator files offered as the reveal", async () => {
    expectFail(
      await verifyRevealFiles(await op(), files(readDir(`${PKG}/operator`))),
      "rv.size",
      /link.json was not selected/,
    );
  });
});

describe("operator loader", () => {
  const serve = (files: Record<string, Uint8Array>, log: string[]) => async (url: string) => {
    log.push(url);
    const name = url.split("/").pop()!;
    return files[name]
      ? new Response(files[name] as Uint8Array<ArrayBuffer>)
      : new Response(null, { status: 404 });
  };
  it("fetches only operator files listed by the manifest, then verifies", async () => {
    const { loadOperatorPackage } = await import("../../src/contract/loadOperator");
    const log: string[] = [];
    const r = await loadOperatorPackage("incident-c", REGISTRY, serve(OP, log));
    expect(r.ok).toBe(true);
    expect(log.every((u) => u.startsWith("packages/incident-c/operator/"))).toBe(true);
    expect(log.some((u) => u.includes("reveal"))).toBe(false);
    expect(log).toHaveLength(7);
  });
  it("refuses path-like section names before fetching them", async () => {
    const { loadOperatorPackage } = await import("../../src/contract/loadOperator");
    const core = parse(OP["manifest.core.json"]!);
    core.sections.push({ file: "../reveal/truth.json", sha256: "0".repeat(64), bytes: 1 });
    const log: string[] = [];
    const r = await loadOperatorPackage(
      "incident-c",
      REGISTRY,
      serve({ ...OP, "manifest.core.json": enc(core) }, log),
    );
    expect(r.ok).toBe(false);
    expect(log.some((u) => u.includes("reveal"))).toBe(false);
  });
  it("reports a missing file as a failed fetch", async () => {
    const { loadOperatorPackage } = await import("../../src/contract/loadOperator");
    const { ["nominal.json"]: _x, ...rest } = OP;
    void _x;
    const r = await loadOperatorPackage("incident-c", REGISTRY, serve(rest, []));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/nominal.json: HTTP 404/);
  });
});
