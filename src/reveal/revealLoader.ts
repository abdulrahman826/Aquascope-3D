import { verifyRevealFiles, type Result, type SuppliedFile, type VerifiedOperator } from "../contract/verify";
import type { Revealed } from "../domain/types";
import { isLockToken, type LockToken } from "../player/lockToken";

/** Reads facilitator-supplied reveal files and verifies them against the operator package's commitment (L5).
 * Requires a lock token: reveal data is never read before the decision is locked. Files are not persisted. */
export async function loadReveal(
  token: LockToken,
  op: VerifiedOperator,
  files: File[],
): Promise<Result<Revealed>> {
  if (!isLockToken(token) || token.packageId !== op.packageId)
    throw new Error("reveal requested without a decision lock");
  const supplied: SuppliedFile[] = await Promise.all(
    files.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })),
  );
  return verifyRevealFiles(op, supplied);
}
