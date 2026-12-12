import type { Check } from "../contract/verify";
import type { ChoiceId, Revealed } from "../domain/types";

/** Player state machine (Blueprint v0.3.1 §5). Pure: no storage, no I/O.
 * In-session guarantee: once LOCKED, no event leads back to OPERATOR. A facilitator reset leads to FACILITATOR_START,
 * and only START (a new session) leads to OPERATOR. */
export const STAGES = ["diagnosis", "investigation", "measurement", "confirmation", "decision"] as const;
export type Stage = (typeof STAGES)[number];

export type State =
  | { s: "FACILITATOR_START" }
  | { s: "RECOVERY"; raw: string; problem: string }
  | { s: "OPERATOR"; stage: Stage; choice: ChoiceId | null }
  | { s: "LOCKED"; choice: ChoiceId }
  | { s: "REVEALING"; choice: ChoiceId }
  | { s: "REVEAL_FAILED"; choice: ChoiceId; checks: Check[]; error: string }
  | { s: "REVEALED"; choice: ChoiceId; checks: Check[]; revealed: Revealed };

export type Event =
  | { t: "START" }
  | { t: "RESTORE_OPEN" }
  | { t: "RESTORE_LOCKED"; choice: ChoiceId }
  | { t: "RECOVER"; raw: string; problem: string }
  | { t: "STAGE"; stage: Stage }
  | { t: "CHOOSE"; choice: ChoiceId }
  | { t: "LOCK" }
  | { t: "REVEAL_BEGIN" }
  | { t: "REVEAL_FAIL"; checks: Check[]; error: string }
  | { t: "REVEAL_OK"; checks: Check[]; revealed: Revealed }
  | { t: "FACILITATOR_RESET" };

export const POST_LOCK: readonly State["s"][] = ["LOCKED", "REVEALING", "REVEAL_FAILED", "REVEALED"];
export const initial: State = { s: "FACILITATOR_START" };

/** Returns the next state, or the same object when the event is not allowed in this state. */
export function next(st: State, e: Event): State {
  switch (st.s) {
    case "FACILITATOR_START":
      if (e.t === "START" || e.t === "RESTORE_OPEN")
        return { s: "OPERATOR", stage: "diagnosis", choice: null };
      if (e.t === "RESTORE_LOCKED") return { s: "LOCKED", choice: e.choice };
      if (e.t === "RECOVER") return { s: "RECOVERY", raw: e.raw, problem: e.problem };
      return st;
    case "RECOVERY":
      return e.t === "FACILITATOR_RESET" ? { s: "FACILITATOR_START" } : st;
    case "OPERATOR":
      if (e.t === "STAGE") return { ...st, stage: e.stage };
      if (e.t === "CHOOSE" && st.stage === "decision") return { ...st, choice: e.choice };
      if (e.t === "LOCK" && st.stage === "decision" && st.choice !== null)
        return { s: "LOCKED", choice: st.choice };
      if (e.t === "FACILITATOR_RESET") return { s: "FACILITATOR_START" };
      return st;
    case "LOCKED":
    case "REVEAL_FAILED":
      if (e.t === "REVEAL_BEGIN") return { s: "REVEALING", choice: st.choice };
      if (e.t === "FACILITATOR_RESET") return { s: "FACILITATOR_START" };
      return st;
    case "REVEALING":
      if (e.t === "REVEAL_FAIL")
        return { s: "REVEAL_FAILED", choice: st.choice, checks: e.checks, error: e.error };
      if (e.t === "REVEAL_OK")
        return { s: "REVEALED", choice: st.choice, checks: e.checks, revealed: e.revealed };
      return st;
    case "REVEALED":
      return e.t === "FACILITATOR_RESET" ? { s: "FACILITATOR_START" } : st;
  }
}
