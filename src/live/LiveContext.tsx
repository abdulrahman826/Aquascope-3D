import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  createSession,
  decide as apiDecide,
  deleteSession,
  getObservation,
  getOperatorPackage,
  getOutcome,
  investigate as apiInvestigate,
  MainError,
  mainHealth,
  operatorConfirm,
  reveal as apiReveal,
  sessionStatus,
  waitFor,
  type MainErrorKind,
  type SessionHandle,
  type SessionRequest,
  type SessionStatus,
} from "./mainClient";
import {
  LiveDataError,
  observationFromFiles,
  operatorFromFiles,
  outcomeFromMain,
  revealFromFiles,
  type LiveObservation,
  type LiveOperator,
  type LiveOutcome,
  type LiveReveal,
} from "./liveDomain";

/** One operator journey on AquaScope Main (live). Main computes everything; this context only sequences the calls,
 * verifies every response and keeps what the operator is allowed to see. */
export type LivePhase =
  | "idle"
  | "starting"
  | "simulating"
  | "observed"
  | "investigating"
  | "decision_ready"
  | "confirming"
  | "deciding"
  | "executing"
  | "verified"
  | "failed";

/** What the scenario author (the person at the screen) introduced. Known to the author only; never sent back by Main,
 * never used by Main's diagnosis. Shown as the author's own note. */
export type AuthorNote = { label: string; request: SessionRequest };

export type LiveError = {
  kind: MainErrorKind | "invalid_data" | "client";
  message: string;
  checks?: unknown[];
};

type State = {
  phase: LivePhase;
  handle: SessionHandle | null;
  status: SessionStatus | null;
  author: AuthorNote | null;
  observation: LiveObservation | null;
  operator: LiveOperator | null;
  outcome: LiveOutcome | null;
  reveal: LiveReveal | null;
  revealing: boolean;
  revealError: string | null;
  error: LiveError | null;
  /** which step failed, so a retry repeats exactly that step */
  failedStep: "start" | "investigate" | "confirm" | "decide" | "resume" | null;
};
const EMPTY: State = {
  phase: "idle",
  handle: null,
  status: null,
  author: null,
  observation: null,
  operator: null,
  outcome: null,
  reveal: null,
  revealing: false,
  revealError: null,
  error: null,
  failedStep: null,
};

type Ctx = State & {
  start: (req: SessionRequest, author: AuthorNote) => Promise<void>;
  investigate: () => Promise<void>;
  confirmAsOperator: (b: {
    event_class: string;
    location: string | null;
    operator_id: string;
    note: string;
  }) => Promise<void>;
  decide: (
    b:
      | { action: "approve"; intervention: { kind: string; target: string } }
      | { action: "reject" | "abstain" },
  ) => Promise<void>;
  revealTruth: (key: string) => Promise<void>;
  reset: () => Promise<void>;
};
const C = createContext<Ctx | null>(null);
export const useLive = () => {
  const c = useContext(C);
  if (!c) throw new Error("useLive outside LiveProvider");
  return c;
};

const STORE_KEY = "aquascope3d.live.v1";
function readSaved(storage: Storage): { handle: SessionHandle; author: AuthorNote | null } | null {
  try {
    const v = JSON.parse(storage.getItem(STORE_KEY) ?? "null");
    return v?.handle?.id && v.handle.token && v.handle.instanceId ? v : null;
  } catch {
    return null;
  }
}
const toError = (e: unknown): LiveError =>
  e instanceof MainError
    ? { kind: e.kind, message: e.message }
    : e instanceof LiveDataError
      ? { kind: "invalid_data", message: e.message, checks: e.checks }
      : { kind: "client", message: (e as Error).message };

export function LiveProvider({
  children,
  storage = sessionStorage,
}: {
  children: ReactNode;
  storage?: Storage;
}) {
  // a reload resumes the session if Main still holds it (read once, synchronously, at mount)
  const [st, setSt] = useState<State>(() => {
    const saved = readSaved(storage);
    return saved ? { ...EMPTY, phase: "simulating", handle: saved.handle, author: saved.author } : EMPTY;
  });
  const ref = useRef(st);
  useLayoutEffect(() => {
    ref.current = st; // the actions read the latest state outside render
  });
  const abort = useRef<AbortController | null>(null);
  const patch = (p: Partial<State>) => setSt((s) => ({ ...s, ...p }));

  const remember = (h: SessionHandle | null, author: AuthorNote | null) => {
    try {
      if (h) storage.setItem(STORE_KEY, JSON.stringify({ handle: h, author }));
      else storage.removeItem(STORE_KEY);
    } catch {
      /* storage unavailable: a reload then starts afresh */
    }
  };
  const newSignal = () => {
    abort.current?.abort();
    abort.current = new AbortController();
    return abort.current.signal;
  };
  const fail = (e: unknown, step: State["failedStep"], keepPhase = false) => {
    if ((e as Error).name === "AbortError") return;
    const err = toError(e);
    setSt((s) => ({
      ...s,
      error: err,
      failedStep: step,
      ...(keepPhase ? {} : { phase: "failed" as const }),
    }));
  };

  /** Re-reads everything Main holds for the session (used after a reload, and after every job). */
  const sync = useCallback(async (h: SessionHandle, signal: AbortSignal) => {
    const status = await sessionStatus(h);
    if (signal.aborted) return;
    const cur = ref.current;
    const observation =
      status.available.observation && !cur.observation
        ? observationFromFiles(await getObservation(h))
        : cur.observation;
    const operator = status.available.operator_package
      ? await operatorFromFiles(await getOperatorPackage(h))
      : null;
    const outcome =
      status.available.outcome && operator && status.decision
        ? outcomeFromMain(await getOutcome(h), operator.incident.network, status.decision.intervention)
        : null;
    if (signal.aborted) return;
    const phase: LivePhase =
      status.state === "simulating"
        ? "simulating"
        : status.state === "observed"
          ? status.job
            ? "investigating"
            : "observed"
          : status.state === "decision_ready"
            ? status.job
              ? "confirming"
              : "decision_ready"
            : status.state === "decided"
              ? "executing"
              : status.state === "verified"
                ? "verified"
                : "failed";
    setSt((s) => ({
      ...s,
      handle: h,
      status,
      observation,
      operator: operator ?? s.operator,
      outcome,
      phase,
      error:
        phase === "failed"
          ? { kind: "http", message: status.error?.message ?? `session ${status.state}` }
          : null,
    }));
  }, []);

  const runJob = async (h: SessionHandle, done: (s: SessionStatus) => boolean, step: State["failedStep"]) => {
    const signal = newSignal();
    try {
      await waitFor(h, done, { signal, onStatus: (status) => patch({ status }) });
      await sync(h, signal);
    } catch (e) {
      fail(e, step);
    }
  };

  const start = async (req: SessionRequest, author: AuthorNote) => {
    const old = ref.current.handle;
    if (old) void deleteSession(old).catch(() => undefined);
    setSt({ ...EMPTY, phase: "starting", author });
    try {
      const h = await createSession(req);
      remember(h, author);
      patch({ handle: h, phase: "simulating" });
      await runJob(h, (s) => s.available.observation, "start");
    } catch (e) {
      fail(e, "start");
    }
  };
  const investigate = async () => {
    const h = ref.current.handle;
    if (!h) return;
    patch({ phase: "investigating", error: null, failedStep: null });
    try {
      await apiInvestigate(h);
      await runJob(h, (s) => s.available.operator_package, "investigate");
    } catch (e) {
      fail(e, "investigate");
    }
  };
  const confirmAsOperator: Ctx["confirmAsOperator"] = async (b) => {
    const h = ref.current.handle;
    if (!h) return;
    patch({ phase: "confirming", error: null, failedStep: null });
    try {
      await operatorConfirm(h, b);
      await runJob(h, (s) => s.state === "decision_ready", "confirm");
    } catch (e) {
      // a refused confirmation (e.g. invalid location) leaves the session where it was
      fail(e, "confirm", true);
      patch({ phase: "decision_ready" });
    }
  };
  const decide: Ctx["decide"] = async (b) => {
    const h = ref.current.handle;
    if (!h) return;
    patch({ phase: "deciding", error: null, failedStep: null });
    try {
      await apiDecide(h, b);
      patch({ phase: "executing" });
      await runJob(h, (s) => s.available.outcome, "decide");
    } catch (e) {
      fail(e, "decide", e instanceof MainError && e.kind === "http");
      if (e instanceof MainError && e.kind === "http") patch({ phase: "decision_ready" });
    }
  };
  const revealTruth = async (key: string) => {
    const { handle: h, operator, status } = ref.current;
    if (!h || !operator || !status?.truth_commitment) return;
    patch({ revealing: true, revealError: null });
    try {
      const r = await apiReveal(h, key);
      const rv = await revealFromFiles(operator, r.files, r.truth_nonce, status.truth_commitment.value);
      patch({ reveal: rv, revealing: false });
    } catch (e) {
      patch({ revealing: false, revealError: toError(e).message });
    }
  };
  const reset = async () => {
    abort.current?.abort();
    const h = ref.current.handle;
    remember(null, null);
    setSt(EMPTY);
    if (h) await deleteSession(h).catch(() => undefined); // best effort: Main also expires idle sessions
  };

  // ...and then asks Main what it still holds for it; if nothing, the reason is shown
  useEffect(() => {
    const h = ref.current.handle;
    if (!h) return;
    const signal = newSignal();
    void sync(h, signal).catch((e) => {
      fail(e, "resume");
      remember(null, null);
    });
    return () => abort.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, at start
  }, []);

  // while a session exists and nothing is running, a light probe notices a Main restart (no polling otherwise)
  useEffect(() => {
    if (
      !st.handle ||
      ["starting", "simulating", "investigating", "confirming", "deciding", "executing", "failed"].includes(
        st.phase,
      )
    )
      return;
    const h = st.handle;
    const id = setInterval(() => {
      void mainHealth().then((hh) => {
        if (ref.current.handle !== h) return;
        if (!hh)
          patch({ error: { kind: "unavailable", message: "AquaScope Main is not reachable right now" } });
        else if (hh.instance_id !== h.instanceId)
          setSt((s) => ({
            ...s,
            phase: "failed",
            error: {
              kind: "restarted",
              message: "AquaScope Main restarted: this session and its results are gone",
            },
          }));
        else if (ref.current.error?.kind === "unavailable") patch({ error: null });
      });
    }, 20_000);
    return () => clearInterval(id);
  }, [st.handle, st.phase]);

  useEffect(() => () => abort.current?.abort(), []);

  return (
    <C.Provider value={{ ...st, start, investigate, confirmAsOperator, decide, revealTruth, reset }}>
      {children}
    </C.Provider>
  );
}
