/** Capability proving the decision is locked. Only the player issues it (on LOCK or a locked restore); the reveal loader
 * refuses to run without one. An in-app guard against accidental early reveal requests, not a security boundary. */
export type LockToken = { readonly packageId: string; readonly choice: string };
const issued = new WeakSet<LockToken>();
export function issueLockToken(packageId: string, choice: string): LockToken {
  const t = Object.freeze({ packageId, choice });
  issued.add(t);
  return t;
}
export const isLockToken = (t: unknown): t is LockToken =>
  typeof t === "object" && t !== null && issued.has(t as LockToken);
