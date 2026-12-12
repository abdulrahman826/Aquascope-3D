import { describe, expect, it } from "vitest";
import { ESLint } from "eslint";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
// @ts-expect-error plain ESM script without types
import { checkDist } from "../../scripts/check-dist.mjs";

describe("reveal import restriction (ESLint)", () => {
  const eslint = new ESLint();
  const lint = async (file: string, code: string) =>
    (await eslint.lintText(code, { filePath: file }))[0]!.messages;
  it("forbids importing src/reveal outside src/player", async () => {
    for (const f of ["src/panels/X.tsx", "src/scene/X.tsx", "src/App.tsx", "src/receipt/x.ts"]) {
      const msgs = await lint(
        f,
        'import { loadReveal } from "../reveal/revealLoader";\nexport const x = loadReveal;\n',
      );
      expect(msgs.some((m) => m.ruleId === "no-restricted-imports")).toBe(true);
    }
  });
  it("allows src/player to import src/reveal", async () => {
    const msgs = await lint(
      "src/player/x.ts",
      'import { loadReveal } from "../reveal/revealLoader";\nexport const x = loadReveal;\n',
    );
    expect(msgs.filter((m) => m.ruleId === "no-restricted-imports")).toEqual([]);
  });
  it("forbids static import of package JSON anywhere", async () => {
    for (const f of ["src/player/x.ts", "src/panels/x.ts"]) {
      const msgs = await lint(
        f,
        'import t from "../../packages/p/reveal/truth.json";\nexport const x = t;\n',
      );
      expect(msgs.some((m) => m.ruleId === "no-restricted-imports")).toBe(true);
    }
  });
});

describe("check-dist (deployment guard)", () => {
  const mk = () => fs.mkdtempSync(path.join(os.tmpdir(), "aq3d-dist-"));
  const put = (root: string, rel: string, data: string) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), data);
  };
  it("passes a dist with only operator files", () => {
    const d = mk(),
      p = mk();
    put(d, "index.html", "<html></html>");
    put(d, "packages/a/operator/network.json", "{}");
    put(p, "a/reveal/truth.json", '{"data":{"scenario_id":"abrupt_leak-123"}}');
    expect(checkDist(d, p).problems).toEqual([]);
  });
  it("fails on reveal paths, reveal names, reveal bytes and leaked scenario_id", () => {
    const d = mk(),
      p = mk();
    const truth = '{"data":{"scenario_id":"abrupt_leak-123"}}';
    put(p, "a/reveal/truth.json", truth);
    put(d, "packages/a/reveal/manifest.core.json", "{}");
    put(d, "assets/truth.json", "{}");
    put(d, "assets/copy.bin", truth);
    put(d, "assets/app.js", 'const s="abrupt_leak-123"');
    const r = checkDist(d, p).problems.join("\n");
    expect(r).toMatch(/reveal path in build/);
    expect(r).toMatch(/reveal-only file name/);
    expect(r).toMatch(/reveal file bytes found/);
    expect(r).toMatch(/scenario_id found in assets\/app.js/);
  });
});
