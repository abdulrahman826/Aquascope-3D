import { describe, expect, it } from "vitest";
import { parseCanonical } from "../../src/contract/canonical";
import { sha256Hex } from "../../src/contract/sha256";
import { verifyOperatorFiles, verifyRevealFiles, type Check } from "../../src/contract/verify";
import type { Revealed } from "../../src/domain/types";
import { POST_LOCK, STAGES, initial, next, type Event, type State } from "../../src/player/machine";
import { COMMITMENT_STATEMENT, buildReceipt, integrityStatement } from "../../src/player/receipt";
import {
  ARCHIVE_KEY,
  SESSION_KEY,
  loadSession,
  lock,
  newRecord,
  readArchive,
  resetSession,
  saveSession,
  withEvent,
} from "../../src/player/session";
import { isLockToken, issueLockToken } from "../../src/player/lockToken";
import { HAS_REVEAL, PKG, REGISTRY, parse, readDir } from "./helpers";

class MemStorage implements Storage {
  private m = new Map<string, string>();
  get length() {
    return this.m.size;
  }
  clear() {
    this.m.clear();
  }
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null;
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
  setItem(k: string, v: string) {
    this.m.set(k, v);
  }
}

const fakeRevealed = {} as Revealed;
const checks: Check[] = [];
const ALL_STATES: State[] = [
  initial,
  { s: "RECOVERY", raw: "x", problem: "p" },
  ...STAGES.flatMap((stage) => [
    { s: "OPERATOR", stage, choice: null } as State,
    { s: "OPERATOR", stage, choice: "act_now" } as State,
  ]),
  { s: "LOCKED", choice: "investigate" },
  { s: "REVEALING", choice: "investigate" },
  { s: "REVEAL_FAILED", choice: "investigate", checks, error: "e" },
  { s: "REVEALED", choice: "investigate", checks, revealed: fakeRevealed },
];
const ALL_EVENTS: Event[] = [
  { t: "START" },
  { t: "RESTORE_OPEN" },
  { t: "RESTORE_LOCKED", choice: "abstain" },
  { t: "RECOVER", raw: "x", problem: "p" },
  ...STAGES.map((stage) => ({ t: "STAGE", stage }) as Event),
  { t: "CHOOSE", choice: "abstain" },
  { t: "CHOOSE", choice: "act_now" },
  { t: "LOCK" },
  { t: "REVEAL_BEGIN" },
  { t: "REVEAL_FAIL", checks, error: "e" },
  { t: "REVEAL_OK", checks, revealed: fakeRevealed },
  { t: "FACILITATOR_RESET" },
];

describe("player state machine", () => {
  it("no event leads from a post-lock state back to operator mode (exhaustive)", () => {
    let pairs = 0;
    for (const st of ALL_STATES.filter((s) => POST_LOCK.includes(s.s)))
      for (const e of ALL_EVENTS) {
        const n = next(st, e);
        expect(n.s, `${st.s} + ${e.t}`).not.toBe("OPERATOR");
        expect(
          n.s === st.s || n.s === "FACILITATOR_START" || POST_LOCK.includes(n.s),
          `${st.s} + ${e.t}`,
        ).toBe(true);
        if (n.s !== st.s && n.s !== "FACILITATOR_START" && "choice" in n)
          expect(n.choice).toBe(st.s === "OPERATOR" ? null : (st as { choice: string }).choice);
        pairs++;
      }
    expect(pairs).toBe(4 * ALL_EVENTS.length);
  });
  it("the locked choice never changes after the lock", () => {
    for (const st of ALL_STATES.filter((s) => POST_LOCK.includes(s.s)))
      for (const e of ALL_EVENTS) {
        const n = next(st, e);
        if ("choice" in n) expect(n.choice).toBe("investigate");
      }
  });
  it("locking needs the decision stage and a choice", () => {
    let st = next(initial, { t: "START" });
    expect(next(st, { t: "LOCK" })).toBe(st);
    expect(next(st, { t: "CHOOSE", choice: "abstain" })).toBe(st);
    st = next(st, { t: "STAGE", stage: "decision" });
    expect(next(st, { t: "LOCK" })).toBe(st);
    st = next(st, { t: "CHOOSE", choice: "abstain" });
    expect(next(st, { t: "LOCK" })).toEqual({ s: "LOCKED", choice: "abstain" });
  });
  it("failed reveal stays locked and can be retried", () => {
    let st: State = { s: "LOCKED", choice: "act_now" };
    st = next(next(st, { t: "REVEAL_BEGIN" }), { t: "REVEAL_FAIL", checks, error: "bad" });
    expect(st.s).toBe("REVEAL_FAILED");
    st = next(next(st, { t: "REVEAL_BEGIN" }), { t: "REVEAL_OK", checks, revealed: fakeRevealed });
    expect(st).toMatchObject({ s: "REVEALED", choice: "act_now" });
  });
  it("lock tokens are only those the player issued", () => {
    expect(isLockToken(issueLockToken("p", "abstain"))).toBe(true);
    expect(isLockToken(Object.freeze({ packageId: "p", choice: "abstain" }))).toBe(false);
    expect(isLockToken(null)).toBe(false);
  });
});

describe("session record persistence", () => {
  const PKGID = "primary-leak",
    ROOT = "a".repeat(64);
  it("none, valid, and every kind of invalid record", () => {
    const s = new MemStorage();
    expect(loadSession(s, PKGID, ROOT)).toEqual({ kind: "none" });
    const r = lock(newRecord(PKGID, ROOT), "investigate");
    saveSession(s, r);
    expect(loadSession(s, PKGID, ROOT)).toEqual({ kind: "valid", record: r });
    const bad = (raw: string, re: RegExp) => {
      s.setItem(SESSION_KEY, raw);
      const l = loadSession(s, PKGID, ROOT);
      expect(l.kind).toBe("invalid");
      if (l.kind === "invalid") {
        expect(l.problem).toMatch(re);
        expect(l.raw).toBe(raw);
      }
    };
    bad("{not json", /not valid JSON/);
    bad(JSON.stringify({ ...r, choice: "everything" }), /schema/);
    bad(JSON.stringify({ ...r, extra: 1 }), /schema/);
    bad(JSON.stringify({ ...r, packageId: "other" }), /package other/);
    bad(JSON.stringify({ ...r, operatorRoot: "b".repeat(64) }), /operator root/);
    bad(JSON.stringify({ ...r, lockedAt: null }), /lock time/);
    bad(JSON.stringify({ ...r, choice: "abstain" }), /lock event/);
    bad(JSON.stringify({ ...r, events: r.events.filter((e) => e.type !== "locked") }), /lock event/);
  });
  it("cannot lock twice", () => {
    expect(() => lock(lock(newRecord(PKGID, ROOT), "abstain"), "act_now")).toThrow(/already locked/);
  });
  it("reset archives the previous record verbatim before clearing", () => {
    const s = new MemStorage();
    const r = lock(newRecord(PKGID, ROOT), "abstain");
    saveSession(s, r);
    resetSession(s);
    expect(s.getItem(SESSION_KEY)).toBeNull();
    const a = readArchive(s);
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({ kind: "session", sessionId: r.sessionId, text: JSON.stringify(r) });
    s.setItem(SESSION_KEY, "{garbage");
    resetSession(s);
    expect(readArchive(s)[1]).toMatchObject({ kind: "session", sessionId: null, text: "{garbage" });
    expect(s.getItem(ARCHIVE_KEY)).not.toBeNull();
  });
  it("events are capped at the schema maximum", () => {
    let r = newRecord(PKGID, ROOT);
    for (let i = 0; i < 250; i++) r = withEvent(r, "restored");
    expect(r.events).toHaveLength(200);
    expect(r.events[0]!.type).toBe("facilitator_start");
  });
});

describe.runIf(HAS_REVEAL)("trust receipt — needs the local, git-ignored reveal", () => {
  it("is schema-valid canonical JSON whose hash, wording and outcome pointers check out", async () => {
    const op = await verifyOperatorFiles(readDir(`${PKG}/operator`), REGISTRY, "primary-leak");
    if (!op.ok) throw new Error(op.error);
    const RV = readDir(`${PKG}/reveal`);
    const rv = await verifyRevealFiles(
      op.value,
      Object.entries(RV).map(([name, bytes]) => ({ name, bytes })),
    );
    if (!rv.ok) throw new Error(rv.error);
    const rec = lock(newRecord("primary-leak", op.value.operatorRoot), "act_now");
    const b = await buildReceipt({
      incident: op.value.incident,
      revealed: rv.value,
      record: rec,
      operatorChecks: op.checks,
      revealChecks: rv.checks,
      app: { commit: "abc123", dirty: false },
    });
    expect(await sha256Hex(b.bytes)).toBe(b.sha256);
    const parsed = parseCanonical(b.bytes) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(parsed.statements).toContain(integrityStatement("abc123"));
    expect(parsed.statements).toContain(COMMITMENT_STATEMENT);
    expect(parsed.session.choice).toBe("act_now");
    expect(parsed.verification.reveal.every((c: Check) => c.status === "pass")).toBe(true);
    expect(parsed.outcomes).toHaveLength(33);
    // every outcome value is exactly what its JSON pointer points at in the reveal file
    for (const o of parsed.outcomes) {
      const sec = parseCanonical(RV[`${o.source.section}.json`]!) as unknown;
      const at = o.source.pointer
        .split("/")
        .slice(1)
        .reduce(
          (v: Record<string, unknown> | undefined, k: string) =>
            v?.[k] as Record<string, unknown> | undefined,
          sec as Record<string, unknown>,
        );
      expect(at ?? null, `${o.choice}.${o.field}`).toEqual(o.value);
    }
    const act = parsed.outcomes.find(
      (o: { choice: string; field: string }) => o.choice === "act_now" && o.field === "actual_leak_flow_L_s",
    );
    // expected value from the reveal file itself (never written in the repo); the commitment pins those bytes
    expect(act.value).toBe(
      parse(RV["counterfactuals.json"]!).data.outcomes.act_now.outcome.actual_leak_flow_L_s,
    );
  });
});

describe("reveal loader requires the lock token", () => {
  it("refuses a forged or missing token before reading any file", async () => {
    const { loadReveal } = await import("../../src/reveal/revealLoader");
    const op = await verifyOperatorFiles(readDir(`${PKG}/operator`), REGISTRY, "primary-leak");
    if (!op.ok) throw new Error(op.error);
    let read = false;
    const spy = {
      name: "truth.json",
      arrayBuffer: async () => ((read = true), new ArrayBuffer(0)),
    } as unknown as File;
    const forged = Object.freeze({ packageId: "primary-leak", choice: "act_now" });
    await expect(loadReveal(forged, op.value, [spy])).rejects.toThrow(/without a decision lock/);
    await expect(loadReveal(null as never, op.value, [spy])).rejects.toThrow(/without a decision lock/);
    await expect(loadReveal(issueLockToken("other-package", "act_now"), op.value, [spy])).rejects.toThrow(
      /without a decision lock/,
    );
    expect(read).toBe(false);
  });
});
