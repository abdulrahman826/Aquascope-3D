/* Package verifier (Blueprint v0.3.1 §2–§3, levels L0–L5). Every check is explicit; nothing is "verified" unless all pass.
 * Bytes are hashed before they are parsed; parsing requires canonical bytes. */
import { CanonicalError, parseCanonical } from "./canonical";
import { MAX_FILE_BYTES, NAME, RESERVED, fileSetProblem, sectionNameProblem } from "./paths";
import type { Registry } from "./registry";
import {
  OPERATOR_SECTIONS,
  OPTIONAL_REVEAL_SECTIONS,
  REVEAL_SECTIONS,
  SUPPORTED_MAJOR,
  errorsOf,
  sectionData,
  validators,
} from "./schemas";
import { sha256Hex } from "./sha256";
import { normaliseOperator, normaliseReveal, type OperatorCore } from "../domain/normalise";
import type { OperatorIncident, Revealed } from "../domain/types";

export type Level = "L0" | "L1" | "L2" | "L3" | "L4" | "L5";
export type CheckStatus = "pass" | "fail" | "not_run";
export type Check = { id: string; level: Level; label: string; status: CheckStatus; detail: string };
export type Result<T> =
  { ok: true; checks: Check[]; value: T } | { ok: false; checks: Check[]; error: string };

class Fail extends Error {}

/** Runs checks in order. After the first failure every later check is recorded as not_run. */
class Runner {
  checks: Check[] = [];
  private failed: string | null = null;
  async step(id: string, level: Level, label: string, fn: () => unknown | Promise<unknown>): Promise<void> {
    if (this.failed !== null) {
      this.checks.push({ id, level, label, status: "not_run", detail: "not run: an earlier check failed" });
      return;
    }
    try {
      const detail = await fn();
      this.checks.push({
        id,
        level,
        label,
        status: "pass",
        detail: typeof detail === "string" ? detail : "",
      });
    } catch (e) {
      const msg =
        e instanceof Fail || e instanceof CanonicalError
          ? e.message
          : `${(e as Error).name}: ${(e as Error).message}`;
      this.checks.push({ id, level, label, status: "fail", detail: msg });
      this.failed = `${label}: ${msg}`;
    }
  }
  result<T>(value: () => T): Result<T> {
    return this.failed === null
      ? { ok: true, checks: this.checks, value: value() }
      : { ok: false, checks: this.checks, error: this.failed };
  }
}

const need = (cond: unknown, msg: string | null): void => {
  if (!cond) throw new Fail(msg ?? "check failed");
};
const major = (v: string) => Number(v.split(".")[0]);
const FORBIDDEN_OPERATOR_KEYS = new Set([
  "scenario_id",
  "spec",
  "ground_truth",
  "hidden_state",
  "model_mismatch",
  "true_fault",
  "true_class",
  "true_location",
  "per_step_event_active",
  "diagnosis_matched_truth",
]);
const REVEAL_FILE_NAMES = new Set([
  "truth.json",
  "verification.json",
  "counterfactuals.json",
  "evaluation.json",
  "remediation.json",
  "link.json",
]);
const SCENARIO_ID_SHAPE = /^[a-z_]+-[0-9a-f]{10}$/;

/** L3: returns the first place where operator data contains truth, or null. */
export function findTruth(o: unknown, where = "$"): string | null {
  if (Array.isArray(o)) {
    for (let i = 0; i < o.length; i++) {
      const r = findTruth(o[i], `${where}/${i}`);
      if (r) return r;
    }
  } else if (o !== null && typeof o === "object") {
    for (const [k, v] of Object.entries(o)) {
      if (FORBIDDEN_OPERATOR_KEYS.has(k)) return `truth key "${k}" at ${where}`;
      const r = findTruth(v, `${where}/${k}`);
      if (r) return r;
    }
  } else if (typeof o === "string" && (SCENARIO_ID_SHAPE.test(o) || REVEAL_FILE_NAMES.has(o))) {
    return `scenario-id-shaped or reveal file name string at ${where}`;
  }
  return null;
}

export type VerifiedOperator = {
  packageId: string;
  operatorRoot: string;
  revealCommitment: string;
  incident: OperatorIncident;
  /** the verified section envelopes (schema-checked), e.g. for nominal.data.full_state */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- envelopes are schema-validated JSON
  sections: Record<string, any>;
};

/* eslint-disable @typescript-eslint/no-explicit-any -- parsed JSON is checked by schema before typed use */
export async function verifyOperatorFiles(
  files: Record<string, Uint8Array>,
  registry: Registry,
  expectedPackageId: string,
): Promise<Result<VerifiedOperator>> {
  const r = new Runner();
  const parsed: Record<string, any> = {};
  let rOp = "",
    core: any,
    entry: { operatorRoot: string; revealCommitment: string } | undefined;
  await r.step("op.size", "L0", "File sizes within limit", () => {
    for (const [n, b] of Object.entries(files))
      need(b.length <= MAX_FILE_BYTES, `${n} exceeds ${MAX_FILE_BYTES} bytes`);
    need(files["manifest.core.json"] && files["manifest.json"], "operator manifest files missing");
  });
  await r.step("op.registry", "L0", "Operator root matches the registry embedded in this build", async () => {
    entry = registry.get(expectedPackageId);
    need(entry, `package ${expectedPackageId} is not in the embedded registry`);
    rOp = await sha256Hex(files["manifest.core.json"]!); // hash the received bytes before parsing
    need(
      rOp === entry!.operatorRoot,
      `operator root ${rOp.slice(0, 12)}… is not the registered ${entry!.operatorRoot.slice(0, 12)}…`,
    );
    return `R_op ${rOp}`;
  });
  await r.step("op.canonical", "L1", "Every file is canonical JSON", () => {
    for (const [n, b] of Object.entries(files)) {
      try {
        parsed[n] = parseCanonical(b);
      } catch (e) {
        throw new Fail(`${n}: ${(e as Error).message}`);
      }
    }
  });
  await r.step("op.manifest", "L1", "Operator manifest schema and version", () => {
    core = parsed["manifest.core.json"];
    need(
      typeof core?.schema_version === "string" && major(core.schema_version) === SUPPORTED_MAJOR,
      `unsupported package version ${core?.schema_version} (this build supports ${SUPPORTED_MAJOR}.x)`,
    );
    need(validators.operatorCore(core), errorsOf(validators.operatorCore));
    need(
      core.package_id === expectedPackageId,
      `manifest names package ${core.package_id}, expected ${expectedPackageId}`,
    );
    need(
      core.reveal_commitment.value === entry!.revealCommitment,
      "reveal commitment differs from the registry",
    );
  });
  await r.step("op.fileset", "L0", "Exact operator file set", () => {
    const p = fileSetProblem(
      core.sections.map((e: any) => e.file),
      Object.keys(files),
      "operator",
    );
    need(p === null, p);
  });
  await r.step("op.hashes", "L0", "Section hashes and byte lengths", async () => {
    for (const e of core.sections) {
      const b = files[e.file]!;
      need(b.length === e.bytes, `${e.file}: ${b.length} bytes, manifest says ${e.bytes}`);
      need((await sha256Hex(b)) === e.sha256, `${e.file}: SHA-256 does not match manifest`);
    }
    return `${core.sections.length} sections`;
  });
  await r.step("op.volatile", "L1", "Volatile wrapper points at this manifest", () => {
    const v = parsed["manifest.json"];
    need(validators.volatile(v), errorsOf(validators.volatile));
    need(major(v.schema_version) === SUPPORTED_MAJOR, `unsupported volatile version ${v.schema_version}`);
    need(v.core_sha256 === rOp, "manifest.json does not reference this manifest.core.json");
  });
  const sections: Record<string, any> = {};
  await r.step("op.sections", "L2", "Section schemas", () => {
    for (const e of core.sections) {
      const env = parsed[e.file];
      need(validators.section(env), `${e.file}: ${errorsOf(validators.section)}`);
      need(
        major(env.schema_version) === SUPPORTED_MAJOR,
        `${e.file}: unsupported section version ${env.schema_version}`,
      );
      need(`${env.section}.json` === e.file, `${e.file} declares section "${env.section}"`);
      need(
        (OPERATOR_SECTIONS as readonly string[]).includes(env.section),
        `${env.section} is not an operator section`,
      );
      need(
        !["simulator_truth", "evaluation"].includes(env.visibility),
        `${e.file} has reveal-only visibility ${env.visibility}`,
      );
      need(
        env.aquascope_commit === core.source.aquascope_commit,
        `${e.file} is from a different Core commit`,
      );
      need(sectionData[env.section]!(env.data), `${e.file}: ${errorsOf(sectionData[env.section]!)}`);
      sections[env.section] = env;
    }
    for (const s of OPERATOR_SECTIONS) need(sections[s], `missing operator section ${s}`);
  });
  await r.step("op.redaction", "L3", "No simulator truth in operator data", () => {
    for (const [n, v] of Object.entries(parsed)) {
      const hit = findTruth(n === "manifest.core.json" ? { ...v, reveal_commitment: null } : v);
      need(hit === null, `${n}: ${hit}`);
    }
  });
  let incident: OperatorIncident | undefined;
  await r.step("op.meaning", "L4", "References resolve, series lengths and stages are consistent", () => {
    incident = normaliseOperator(core as OperatorCore, rOp, sections);
    return `${incident.network.nodes.length} nodes, ${incident.network.links.length} links, ${incident.time_s.length} samples`;
  });
  return r.result(() => ({
    packageId: expectedPackageId,
    operatorRoot: rOp,
    revealCommitment: core.reveal_commitment.value,
    incident: incident!,
    sections,
  }));
}

export type SuppliedFile = { name: string; bytes: Uint8Array };

export async function verifyRevealFiles(
  op: VerifiedOperator,
  supplied: SuppliedFile[],
): Promise<Result<Revealed>> {
  const r = await verifyReveal(op, supplied);
  return r.ok ? { ok: true, checks: r.checks, value: r.value.revealed } : r;
}

export type VerifiedReveal = { revealed: Revealed; sections: Record<string, any> };

/** Reveal verification (L5) returning the domain model and the verified section envelopes. */
export async function verifyReveal(
  op: VerifiedOperator,
  supplied: SuppliedFile[],
): Promise<Result<VerifiedReveal>> {
  const r = new Runner();
  const files: Record<string, Uint8Array> = {};
  const parsed: Record<string, any> = {};
  let rp: any;
  await r.step("rv.names", "L5", "File names (no paths, no duplicates, no unexpected names)", () => {
    need(supplied.length > 0, "no files were selected");
    for (const f of supplied) {
      need(NAME.test(f.name) || RESERVED.has(f.name), `illegal file name ${JSON.stringify(f.name)}`);
      need(!(f.name in files), `${f.name} was selected twice`);
      files[f.name] = f.bytes;
    }
    const p = sectionNameProblem(supplied.map((f) => f.name).filter((n) => !RESERVED.has(n)));
    need(p === null, p);
  });
  await r.step("rv.size", "L5", "File sizes within limit", () => {
    for (const f of supplied)
      need(f.bytes.length <= MAX_FILE_BYTES, `${f.name} exceeds ${MAX_FILE_BYTES} bytes`);
    for (const m of ["manifest.core.json", "manifest.json", "link.json"])
      need(files[m], `${m} was not selected`);
  });
  await r.step("rv.commitment", "L5", "Reveal matches the commitment fixed before the decision", async () => {
    const c = await sha256Hex(files["manifest.core.json"]!); // hash before parsing
    need(c === op.revealCommitment, "this reveal is not the one committed to in the operator package");
    return `C ${c}`;
  });
  await r.step("rv.canonical", "L5", "Every file is canonical JSON", () => {
    for (const [n, b] of Object.entries(files)) {
      try {
        parsed[n] = parseCanonical(b);
      } catch (e) {
        throw new Fail(`${n}: ${(e as Error).message}`);
      }
    }
  });
  await r.step("rv.manifest", "L5", "Reveal manifest, link and volatile schemas and versions", () => {
    rp = parsed["manifest.core.json"];
    for (const [n, v] of [
      ["manifest.core.json", validators.revealCore],
      ["link.json", validators.revealLink],
      ["manifest.json", validators.volatile],
    ] as const) {
      need(
        typeof parsed[n]?.schema_version === "string" && major(parsed[n].schema_version) === SUPPORTED_MAJOR,
        `${n}: unsupported version`,
      );
      need(v(parsed[n]), `${n}: ${errorsOf(v)}`);
    }
  });
  await r.step("rv.fileset", "L5", "Exact reveal file set", () => {
    const p = fileSetProblem(
      rp.sections.map((e: any) => e.file),
      Object.keys(files),
      "reveal",
    );
    need(p === null, p);
  });
  await r.step("rv.hashes", "L5", "Section hashes and byte lengths", async () => {
    for (const e of rp.sections) {
      const b = files[e.file]!;
      need(
        b.length === e.bytes && (await sha256Hex(b)) === e.sha256,
        `${e.file} does not match the reveal manifest`,
      );
    }
  });
  await r.step("rv.link", "L5", "Reveal is linked to this operator package", () => {
    const l = parsed["link.json"];
    need(l.operator_root === op.operatorRoot, "link.json names a different operator package");
    need(l.reveal_commitment === op.revealCommitment, "link.json names a different commitment");
    need(l.package_id === op.packageId && rp.package_id === op.packageId, "package IDs differ");
    need(
      parsed["manifest.json"].core_sha256 === op.revealCommitment,
      "manifest.json does not reference this reveal core",
    );
  });
  const sections: Record<string, any> = {};
  await r.step("rv.sections", "L5", "Reveal section schemas", () => {
    for (const e of rp.sections) {
      const env = parsed[e.file];
      need(validators.section(env), `${e.file}: ${errorsOf(validators.section)}`);
      need(
        `${env.section}.json` === e.file &&
          ([...REVEAL_SECTIONS, ...OPTIONAL_REVEAL_SECTIONS] as readonly string[]).includes(env.section),
        `${e.file} is not a reveal section`,
      );
      need(env.aquascope_commit === op.incident.core.commit, `${e.file} is from a different Core commit`);
      need(sectionData[env.section]!(env.data), `${e.file}: ${errorsOf(sectionData[env.section]!)}`);
      sections[env.section] = env;
    }
    for (const s of REVEAL_SECTIONS) need(sections[s], `missing reveal section ${s}`);
  });
  let revealed: Revealed | undefined;
  await r.step("rv.meaning", "L5", "Reveal references resolve and match the operator choices", () => {
    revealed = normaliseReveal(op.incident, sections);
  });
  return r.result(() => ({ revealed: revealed!, sections }));
}
