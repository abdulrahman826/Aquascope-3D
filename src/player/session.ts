import { errorsOf, validators } from "../contract/schemas";
import type { ChoiceId } from "../domain/types";

/** Session record persistence (Blueprint v0.3.1 §5). Best effort: browser storage is not tamper-proof. */
export const SESSION_KEY = "aquascope3d.session.v1";
export const ARCHIVE_KEY = "aquascope3d.archive.v1";
const ARCHIVE_MAX = 50; // ponytail: oldest entries dropped beyond 50; the archive is convenience storage, not evidence

export type EventType =
  | "facilitator_start"
  | "facilitator_reset"
  | "locked"
  | "restored"
  | "reveal_failed"
  | "reveal_verified"
  | "receipt_created";
export type SessionEvent = { type: EventType; at: string; detail?: string };
export type SessionRecord = {
  v: 1;
  sessionId: string;
  packageId: string;
  operatorRoot: string;
  choice: ChoiceId | null;
  lockedAt: string | null;
  events: SessionEvent[];
};
export type ArchiveEntry = {
  kind: "session" | "receipt";
  archivedAt: string;
  sessionId: string | null;
  text: string;
};

export type Loaded =
  | { kind: "none" }
  | { kind: "valid"; record: SessionRecord }
  | { kind: "invalid"; raw: string; problem: string };

const now = () => new Date().toISOString();
const hex = (n: number) =>
  [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, "0")).join("");

export function newRecord(packageId: string, operatorRoot: string): SessionRecord {
  return {
    v: 1,
    sessionId: hex(16),
    packageId,
    operatorRoot,
    choice: null,
    lockedAt: null,
    events: [{ type: "facilitator_start", at: now() }],
  };
}

export function withEvent(r: SessionRecord, type: EventType, detail?: string): SessionRecord {
  if (r.events.length >= 200) return r; // schema cap; earliest events (start, lock) are the ones that matter and are kept
  const e: SessionEvent =
    detail === undefined ? { type, at: now() } : { type, at: now(), detail: detail.slice(0, 500) };
  return { ...r, events: [...r.events, e] };
}

export function lock(r: SessionRecord, choice: ChoiceId): SessionRecord {
  if (r.choice !== null || r.lockedAt !== null) throw new Error("session is already locked");
  return withEvent({ ...r, choice, lockedAt: now() }, "locked", choice);
}

/** Problem with a parsed record for this package, or null. Schema first, then meaning. */
export function recordProblem(rec: unknown, packageId: string, operatorRoot: string): string | null {
  if (!validators.sessionRecord(rec))
    return `does not match the session-record schema: ${errorsOf(validators.sessionRecord)}`;
  const r = rec as SessionRecord;
  if (r.packageId !== packageId) return `is for package ${r.packageId}, not ${packageId}`;
  if (r.operatorRoot !== operatorRoot)
    return "is for a different version of this package (operator root differs)";
  if ((r.choice === null) !== (r.lockedAt === null))
    return "has a choice without a lock time, or a lock time without a choice";
  const locks = r.events.filter((e) => e.type === "locked");
  if (r.choice === null ? locks.length > 0 : locks.length !== 1 || locks[0]!.detail !== r.choice)
    return "lock event does not agree with the recorded choice";
  return null;
}

export function loadSession(storage: Storage, packageId: string, operatorRoot: string): Loaded {
  const raw = storage.getItem(SESSION_KEY);
  if (raw === null) return { kind: "none" };
  let rec: unknown;
  try {
    rec = JSON.parse(raw);
  } catch {
    return { kind: "invalid", raw, problem: "is not valid JSON" };
  }
  const problem = recordProblem(rec, packageId, operatorRoot);
  return problem === null
    ? { kind: "valid", record: rec as SessionRecord }
    : { kind: "invalid", raw, problem };
}

export function saveSession(storage: Storage, r: SessionRecord): void {
  storage.setItem(SESSION_KEY, JSON.stringify(r));
}

export function readArchive(storage: Storage): ArchiveEntry[] {
  try {
    const a = JSON.parse(storage.getItem(ARCHIVE_KEY) ?? "[]") as unknown;
    return Array.isArray(a) ? (a as ArchiveEntry[]) : [];
  } catch {
    return [];
  }
}
export function archive(storage: Storage, e: Omit<ArchiveEntry, "archivedAt">): void {
  storage.setItem(
    ARCHIVE_KEY,
    JSON.stringify([...readArchive(storage), { ...e, archivedAt: now() }].slice(-ARCHIVE_MAX)),
  );
}

/** Facilitator reset: archive the current raw record (valid or not), then clear it. */
export function resetSession(storage: Storage): void {
  const raw = storage.getItem(SESSION_KEY);
  if (raw !== null) {
    let id: string | null = null;
    try {
      const p = JSON.parse(raw) as { sessionId?: unknown };
      id = typeof p.sessionId === "string" ? p.sessionId : null;
    } catch {
      /* invalid record: archived verbatim */
    }
    archive(storage, { kind: "session", sessionId: id, text: raw });
  }
  storage.removeItem(SESSION_KEY);
}

export const resetPhrase = (packageId: string) => `RESET ${packageId}`;
