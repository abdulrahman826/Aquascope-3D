import { parseCanonical } from "./canonical";
import { sectionNameProblem } from "./paths";
import type { Registry } from "./registry";
import { verifyOperatorFiles, type Check, type Result, type VerifiedOperator } from "./verify";

type Fetcher = (url: string) => Promise<Response>;

/** Fetches packages/<id>/operator/* (only file names that pass the path rules) and verifies them. Never touches reveal/. */
export async function loadOperatorPackage(
  packageId: string,
  registry: Registry,
  fetcher: Fetcher = (u) => fetch(u, { cache: "no-store" }),
): Promise<Result<VerifiedOperator>> {
  const fail = (detail: string): Result<VerifiedOperator> => {
    const c: Check = { id: "op.fetch", level: "L0", label: "Fetch operator package", status: "fail", detail };
    return { ok: false, checks: [c], error: detail };
  };
  if (!/^[a-z0-9][a-z0-9_-]{0,62}$/.test(packageId)) return fail("invalid package id");
  const base = `packages/${packageId}/operator/`;
  const get = async (name: string) => {
    const r = await fetcher(base + name);
    if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
    return new Uint8Array(await r.arrayBuffer());
  };
  try {
    const files: Record<string, Uint8Array> = {
      "manifest.core.json": await get("manifest.core.json"),
      "manifest.json": await get("manifest.json"),
    };
    let names: string[];
    try {
      // Read only the section names here; the verifier re-checks everything from the raw bytes.
      names = (
        (parseCanonical(files["manifest.core.json"]!) as { sections?: { file?: unknown }[] }).sections ?? []
      ).map((e) => String(e.file));
    } catch (e) {
      return fail(`manifest.core.json is not canonical JSON: ${(e as Error).message}`);
    }
    const p = sectionNameProblem(names);
    if (p) return fail(p);
    for (const n of names) files[n] = await get(n);
    return await verifyOperatorFiles(files, registry, packageId);
  } catch (e) {
    return fail((e as Error).message);
  }
}
