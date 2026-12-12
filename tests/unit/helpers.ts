import fs from "node:fs";
import { encodeCanonical, parseCanonical } from "../../src/contract/canonical";
import { sha256Hex } from "../../src/contract/sha256";
import { parseRegistry, type Registry } from "../../src/contract/registry";

export const PKG = "packages/primary-leak";
export const HAS_REVEAL = fs.existsSync(`${PKG}/reveal`);
export const readDir = (d: string): Record<string, Uint8Array> =>
  Object.fromEntries(fs.readdirSync(d).map((f) => [f, new Uint8Array(fs.readFileSync(`${d}/${f}`))]));
export const REGISTRY: Registry = parseRegistry(fs.readFileSync("registry/ROOTS.txt", "utf8"));
export const clone = <T>(v: T): T => structuredClone(v);
/* eslint-disable @typescript-eslint/no-explicit-any */
export const parse = (b: Uint8Array): any => parseCanonical(b);
export const enc = (v: unknown) => encodeCanonical(v);

/** Re-pack an operator package after mutating parsed sections/manifest; returns files and a registry that accepts it. */
export async function repackOperator(
  files: Record<string, Uint8Array>,
  mutate: (sections: Record<string, any>, core: any) => void,
): Promise<{ files: Record<string, Uint8Array>; registry: Registry }> {
  const core = parse(files["manifest.core.json"]!);
  const sections: Record<string, any> = {};
  for (const e of core.sections) sections[e.file] = parse(files[e.file]!);
  mutate(sections, core);
  const out: Record<string, Uint8Array> = {};
  core.sections = [];
  for (const f of Object.keys(sections).sort()) {
    out[f] = enc(sections[f]);
    core.sections.push({ file: f, sha256: await sha256Hex(out[f]!), bytes: out[f]!.length });
  }
  out["manifest.core.json"] = enc(core);
  const root = await sha256Hex(out["manifest.core.json"]!);
  out["manifest.json"] = enc({ ...parse(files["manifest.json"]!), core_sha256: root });
  return {
    files: out,
    registry: parseRegistry(`${core.package_id} ${root} ${core.reveal_commitment.value}\n`),
  };
}
