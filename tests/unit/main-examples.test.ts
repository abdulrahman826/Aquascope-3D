import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseRegistry } from "../../src/contract/registry";
import { verifyOperatorFiles, verifyReveal } from "../../src/contract/verify";
import { readDir } from "./helpers";

/* AquaScope Main's published reference packages (contract 2.0, R4) must pass THIS app's importer: operator L0–L4 and
 * reveal L5. Runs when the Main checkout is next to this one (or AQUASCOPE_MAIN_DIR points to it). */
const MAIN = path.resolve(process.env.AQUASCOPE_MAIN_DIR ?? "../aquascope");
const EX = path.join(MAIN, "docs", "integration", "examples");
const present = fs.existsSync(path.join(EX, "INDEX.json"));

describe.runIf(present)("AquaScope Main's reference packages (docs/integration/examples)", () => {
  const index = present
    ? (JSON.parse(fs.readFileSync(path.join(EX, "INDEX.json"), "utf8")) as {
        schema_version: string;
        packages: {
          package_id: string;
          operator_root: string;
          reveal_commitment: string;
          main_decision: string;
        }[];
      })
    : { schema_version: "", packages: [] };

  it("covers every decision Main can make, in contract 2.0", () => {
    expect(index.schema_version).toBe("2.0.0");
    expect(new Set(index.packages.map((p) => p.main_decision))).toEqual(
      new Set(["act_now", "investigate", "abstain"]),
    );
  });

  for (const p of index.packages)
    it(`${p.package_id} verifies end to end and the decision matches the index`, async () => {
      const reg = parseRegistry(`${p.package_id} ${p.operator_root} ${p.reveal_commitment}\n`);
      const op = await verifyOperatorFiles(
        readDir(path.join(EX, p.package_id, "operator")),
        reg,
        p.package_id,
      );
      expect(op.ok, op.ok ? "" : op.error).toBe(true);
      if (!op.ok) return;
      expect(op.checks.every((c) => c.status === "pass")).toBe(true);
      expect(op.value.sections.decisions!.data.decision.kind).toBe(p.main_decision);
      const files = readDir(path.join(EX, p.package_id, "reveal"));
      const rv = await verifyReveal(
        op.value,
        Object.entries(files).map(([name, bytes]) => ({ name, bytes })),
      );
      expect(rv.ok, rv.ok ? "" : rv.error).toBe(true);
    });
});
