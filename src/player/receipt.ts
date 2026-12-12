import { encodeCanonical } from "../contract/canonical";
import { errorsOf, validators } from "../contract/schemas";
import { sha256Hex } from "../contract/sha256";
import type { Check } from "../contract/verify";
import type { OperatorIncident, Revealed } from "../domain/types";
import { CHOICES } from "../domain/types";
import type { SessionRecord } from "./session";

/** Exact wording, Blueprint v0.3.1 §6. */
export const integrityStatement = (appCommit: string) =>
  `Integrity: the files received match the registry built into AquaScope 3D build ${appCommit}, and the reveal matches the commitment made before your decision. This detects accidental or unregistered changes. It does not prove who produced the package, that the diagnosis is correct, or that the simulation is physically valid.`;
export const COMMIT_STATEMENT =
  "Commit identifiers record which software versions were used. They do not prove authorship or physical validity.";
export const COMMITMENT_STATEMENT =
  "The reveal is the one fixed before your decision. This says nothing about whether the simulation or diagnosis is physically correct.";
export const LOCK_STATEMENT =
  "The decision lock is enforced within a session by the application. Across reloads it is kept in browser storage, which is not tamper-proof: deliberate clearing or editing cannot be prevented without a trusted external record. This is not cryptographic or irreversible enforcement.";
export const SEPARATION_STATEMENT =
  "Truth separation is enforced by the application and verified by tests: the app never requests reveal files before the decision is locked, and the reveal is checked against a commitment made beforehand. It is not access control. In facilitator mode reveal files are not deployed; whoever holds them can read them.";
export const ARCHIVE_STATEMENT = "The local receipt archive is convenience storage, not durable evidence.";
export const SIMULATED_STATEMENT =
  "All measurements, outcomes and truth values in this receipt come from simulations of EPANET Net1. None are field measurements.";

export type BuiltReceipt = {
  json: string;
  bytes: Uint8Array;
  sha256: string;
  receipt: Record<string, unknown>;
};

const plainChecks = (cs: Check[]) =>
  cs.map(({ id, label, status, detail }) => ({ id, label, status, detail }));

export async function buildReceipt(a: {
  incident: OperatorIncident;
  revealed: Revealed;
  record: SessionRecord;
  operatorChecks: Check[];
  revealChecks: Check[];
  app: { commit: string; dirty: boolean };
}): Promise<BuiltReceipt> {
  const { incident: inc, record: r } = a;
  if (r.choice === null || r.lockedAt === null) throw new Error("a receipt needs a locked decision");
  const receipt = {
    schema: "aquascope3d.trust-receipt",
    schema_version: "1.0.0",
    package_id: inc.packageId,
    display_label: inc.displayLabel,
    core: { commit: inc.core.commit, dirty: inc.core.dirty },
    app: a.app,
    operator_root: inc.operatorRoot,
    reveal_commitment: inc.revealCommitment,
    session: { sessionId: r.sessionId, choice: r.choice, lockedAt: r.lockedAt, events: r.events },
    verification: { operator: plainChecks(a.operatorChecks), reveal: plainChecks(a.revealChecks) },
    outcomes: CHOICES.flatMap((choice) =>
      a.revealed.outcomes[choice].fields.map((f) => ({
        choice,
        field: f.field,
        value: f.value,
        unit: f.unit,
        source: { section: f.prov.section, pointer: f.prov.pointer },
      })),
    ),
    statements: [
      integrityStatement(a.app.commit),
      COMMIT_STATEMENT,
      COMMITMENT_STATEMENT,
      LOCK_STATEMENT,
      SEPARATION_STATEMENT,
      SIMULATED_STATEMENT,
      ARCHIVE_STATEMENT,
    ],
    created_at: new Date().toISOString(),
  };
  if (!validators.trustReceipt(receipt))
    throw new Error(`receipt failed its schema: ${errorsOf(validators.trustReceipt)}`);
  const bytes = encodeCanonical(receipt);
  return { json: new TextDecoder().decode(bytes), bytes, sha256: await sha256Hex(bytes), receipt };
}
