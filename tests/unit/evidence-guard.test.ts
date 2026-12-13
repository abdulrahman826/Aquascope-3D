// The Evidence Centre publishes evidence/**. These tests prove it cannot reveal the Operator Exercise's hidden answer,
// and that the published benchmark evidence is complete and unchanged.
import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { HAS_REVEAL, PKG, parse, readDir } from "./helpers";

const walk = (d: string): string[] =>
  fs
    .readdirSync(d, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const EVIDENCE = walk("evidence");
const text = (f: string) => fs.readFileSync(f, "latin1");
const sha = (f: string) => createHash("sha256").update(fs.readFileSync(f)).digest("hex");
/** Demonstration scenarios take seeds from here up (docs/EXERCISE_REPLACEMENT.md); Core's own data never does. */
const DEMO_SEED_MIN = 7_000_001;

/** Every seed in a file: CSV "seed" columns and JSON "seed": N fields. */
function seeds(f: string): number[] {
  const t = text(f);
  if (f.endsWith(".csv")) {
    const [head, ...lines] = t.trim().split("\n");
    const i = head!.split(",").indexOf("seed");
    return i < 0 ? [] : lines.map((l) => Number(l.split(",")[i])).filter((n) => Number.isFinite(n));
  }
  return [...t.matchAll(/"seed":\s*(\d+)/g)].map((m) => Number(m[1]));
}

describe("published benchmark evidence", () => {
  it("Phase 0 evidence is byte-for-byte unchanged (39 metrics were verified against these bytes)", () => {
    const pinned: Record<string, string> = {
      "classification.json": "d16e3b76f9ffa3b7610cd301d3d9365edde262c0b2943fd4ded495f083ad108a",
      "detection.json": "da2f5d216ba3e30458884778c593f00da9792940e9fe4ec6705741180da01451",
      "investigation.json": "f26a114ec1b3cde81ad6f2602f7617caad08fcd3b588546165a41cdfcd431016",
      "localisation.json": "8b444ccd49a136034a3e0f505601a6d260df25ab1e9593ca277bb7efa6c2a835",
      "provenance.json": "1a48bd62f17b8b0219893043a196c0c77027a4907a83933a30b94d3add5d9a00",
      "recomputed.json": "0cebf5ffdbadbb2848af172d7032bb2163a7b96b5c9d3e561aa9f32155004960",
      "split.json": "8989e059e4d9421901d54a4f0f5f1259f5de4f96cd1c37ac75fc05824effc447",
    };
    for (const [f, h] of Object.entries(pinned)) expect(sha(`evidence/benchmark/${f}`), f).toBe(h);
  });

  it("claim-6 files are Core's committed bytes, as their provenance states, and all 600 cases are there", () => {
    const prov = JSON.parse(text("evidence/benchmark/remediation/provenance.json"));
    expect(Object.keys(prov.files).sort()).toEqual([
      "fresh_test_evaluation.json",
      "fresh_test_rows.csv",
      "fresh_test_scenarios.csv",
    ]);
    for (const [f, e] of Object.entries<{ sha256: string }>(prov.files))
      expect(sha(`evidence/benchmark/remediation/${f}`), f).toBe(e.sha256);
    const scenarios = text("evidence/benchmark/remediation/fresh_test_scenarios.csv").trim().split("\n");
    expect(scenarios.length - 1).toBe(600);
    const re = JSON.parse(text("evidence/benchmark/remediation/recomputed_remediation.json"));
    expect([re.verdict, re.mismatches, re.n_scenarios]).toEqual(["ALL MATCH", 0, 600]);
  });

  it("contains benchmark scenarios only: no seed reaches the demonstration range", () => {
    const all = EVIDENCE.flatMap(seeds);
    expect(all.length).toBeGreaterThan(2000); // the scan really reads the seed fields
    expect(Math.max(...all)).toBeLessThan(DEMO_SEED_MIN);
  });
});

const PRIVATE = "private/incident-b.inputs.json";
const HAS_SECRETS = HAS_REVEAL && fs.existsSync(PRIVATE);
const RETIRED_TRUTH = "retired/primary-leak/reveal/truth.json";

describe.runIf(HAS_SECRETS)(
  "the exercise's hidden answer (needs the local reveal and private inputs)",
  () => {
    const secrets = () => {
      const truth = parse(readDir(`${PKG}/reveal`)["truth.json"]!).data;
      const inputs = JSON.parse(fs.readFileSync(PRIVATE, "utf8"));
      return {
        sid: truth.scenario_id as string,
        nonce: inputs.nonce as string,
        seed: inputs.spec.seed as number,
      };
    };

    it("is a demonstration scenario, labelled so, with no evaluation rows", () => {
      const ev = parse(readDir(`${PKG}/reveal`)["evaluation.json"]!).data;
      expect(ev.case_status).toBe("demonstration_not_evaluation");
      expect(ev.rows).toEqual([]);
      expect(ev.membership_check.scenario_id).toEqual([]);
      expect(ev.membership_check.seed).toEqual([]);
      expect(secrets().seed).toBeGreaterThanOrEqual(DEMO_SEED_MIN);
    });

    it("appears in no evidence file: not its scenario id, nonce or seed", () => {
      const { sid, nonce, seed } = secrets();
      for (const f of EVIDENCE) {
        const t = text(f);
        expect(t.includes(sid), f).toBe(false);
        expect(t.includes(nonce), f).toBe(false);
        expect(seeds(f), f).not.toContain(seed);
      }
    });

    it("appears in no Scenario Library file and shares no seed with it", () => {
      const { sid, nonce, seed } = secrets();
      const files = walk("library");
      expect(files.length).toBeGreaterThan(80);
      for (const f of files) {
        const t = text(f);
        expect(t.includes(sid) || t.includes(nonce), f).toBe(false);
        if (f.endsWith(".json") && f.includes("scenarios")) expect(JSON.parse(t).spec.seed, f).not.toBe(seed);
      }
    });

    it("appears in no committed file", () => {
      const { sid, nonce } = secrets();
      const tracked = execSync("git ls-files -z", { encoding: "utf8" }).split("\0").filter(Boolean);
      for (const f of tracked.filter((f) => fs.existsSync(f))) {
        const t = text(f);
        expect(t.includes(sid) || t.includes(nonce), f).toBe(false);
      }
    });

    it.runIf(fs.existsSync(RETIRED_TRUTH))(
      "positive control: the same scan finds the retired incident",
      () => {
        const sid = JSON.parse(text(RETIRED_TRUTH)).data.scenario_id as string;
        expect(EVIDENCE.some((f) => text(f).includes(sid))).toBe(true);
      },
    );
  },
);
