import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import ROOT_TXT from "../../library/ROOT.txt?raw";
import type { Intervention } from "../domain/types";
import {
  loadLibraryScenario,
  loadManifest,
  ScenarioError,
  verifyScenarioBytes,
  type LibraryManifest,
  type LoadedScenario,
} from "./loadScenario";
import type { RemRun } from "./remediation";
import { loadLibrarySim, loadSimManifest, verifySimBytes, type SimState } from "./sim";

/** Core's full hydraulic state for the active scenario and Core's nominal model (library/sim). Loaded after the
 * scenario; a failure is shown, never papered over: the 3D view then falls back to the flow meters only. */
export type SimLoad = { scenario: SimState | null; nominal: SimState | null; error: string | null };
const simExpect = (s: LoadedScenario, key: string) => ({
  key,
  time_s: s.incident.time_s,
  links: s.incident.network.links.map((l) => l.id),
  junctions: s.incident.network.nodes.filter((n) => n.type === "junction").map((n) => n.id),
  commit: s.coreCommit,
});

export const LIBRARY_ROOT = ROOT_TXT.trim();
const ACTIVE_KEY = "aquascope3d.active.v1";

/** How the active scenario came to exist. "failed" keeps the error visible instead of silently falling back. */
export type Execution =
  | { kind: "library"; key: string }
  | { kind: "live"; jobSeconds: number; steps: { name: string; seconds: number }[] }
  | { kind: "failed"; source: "library" | "live"; error: string; checks?: ScenarioError["checks"] };

/** The operator's decision on one candidate. Results appear only after an approval, from Core. */
export type Decision = {
  key: string;
  intervention: Intervention;
  verdict: "approved" | "rejected";
  at: string;
  /** library: the pre-generated Core run; live: the run Core executed after this approval */
  result: {
    source: "library" | "live";
    run: RemRun;
    seconds?: number;
    steps?: { name: string; seconds: number }[];
  } | null;
  error?: string;
};

type Ctx = {
  manifest: LibraryManifest | null;
  manifestError: string | null;
  active: LoadedScenario | null;
  execution: Execution | null;
  loading: string | null;
  decisions: Decision[];
  sim: SimLoad;
  showTruth: boolean;
  setShowTruth: (b: boolean) => void;
  loadFromLibrary: (key: string, opts?: { showTruth?: boolean }) => Promise<void>;
  acceptLive: (
    bytes: Uint8Array,
    job: { seconds: number; steps: { name: string; seconds: number }[] },
    simBytes?: Uint8Array | null,
    opts?: { showTruth?: boolean },
  ) => Promise<void>;
  liveFailed: (error: string) => void;
  decide: (d: Decision) => void;
  clear: () => void;
};
const C = createContext<Ctx | null>(null);
export const useScenario = () => {
  const c = useContext(C);
  if (!c) throw new Error("useScenario outside ScenarioProvider");
  return c;
};

export function ScenarioProvider({
  children,
  storage = sessionStorage,
}: {
  children: ReactNode;
  storage?: Storage;
}) {
  const [manifest, setManifest] = useState<LibraryManifest | null>(null);
  const [manifestError, setManifestError] = useState<string | null>(null);
  const [active, setActive] = useState<LoadedScenario | null>(null);
  const [execution, setExecution] = useState<Execution | null>(null);
  const [loading, setLoading] = useState<string | null>(null);
  const [decisions, setDecisions] = useState<Decision[]>([]);
  const [showTruth, setShowTruth] = useState(false);
  // keyed by the scenario it belongs to, so a stale result never shows against a newer scenario
  const [simFor, setSim] = useState<SimLoad & { for: LoadedScenario | null }>({
    for: null,
    scenario: null,
    nominal: null,
    error: null,
  });
  const sim: SimLoad =
    simFor.for === active && active ? simFor : { scenario: null, nominal: null, error: null };
  const [liveSim, setLiveSim] = useState<Uint8Array | null>(null);

  useEffect(() => {
    if (!active) return;
    let stop = false;
    void (async () => {
      try {
        const m = await loadSimManifest((u) => fetch(u, { cache: "no-store" }));
        const nominal = await loadLibrarySim(m, simExpect(active, "nominal"));
        const scenario =
          active.mode === "live"
            ? liveSim
              ? await verifySimBytes(liveSim, simExpect(active, active.key))
              : null
            : await loadLibrarySim(m, simExpect(active, active.key));
        if (!stop)
          setSim({
            for: active,
            scenario,
            nominal,
            error: scenario ? null : "Core's live run returned no full hydraulic state",
          });
      } catch (e) {
        if (!stop) setSim({ for: active, scenario: null, nominal: null, error: (e as Error).message });
      }
    })();
    return () => {
      stop = true;
    };
  }, [active, liveSim]);

  const reset = (s: LoadedScenario | null, e: Execution | null) => {
    setActive(s);
    setExecution(e);
    setDecisions([]);
    setShowTruth(false);
  };
  const loadFromLibrary = useCallback(
    async (key: string, m = manifest, opts?: { showTruth?: boolean }) => {
      if (!m) return;
      setLoading(key);
      try {
        const s = await loadLibraryScenario(m, key);
        reset(s, { kind: "library", key });
        if (opts?.showTruth) setShowTruth(true);
        storage.setItem(ACTIVE_KEY, key);
      } catch (e) {
        reset(null, {
          kind: "failed",
          source: "library",
          error: (e as Error).message,
          checks: e instanceof ScenarioError ? e.checks : [],
        });
        storage.removeItem(ACTIVE_KEY);
      } finally {
        setLoading(null);
      }
    },
    [manifest, storage],
  );
  useEffect(() => {
    loadManifest(LIBRARY_ROOT, (u) => fetch(u, { cache: "no-store" }))
      .then((m) => {
        setManifest(m);
        const k = storage.getItem(ACTIVE_KEY); // reload restores a library scenario; live results are not kept
        if (k && m.scenarios.some((s) => s.key === k)) void loadFromLibrary(k, m);
      })
      .catch((e: Error) => setManifestError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, at start
  }, []);

  const acceptLive = async (
    bytes: Uint8Array,
    job: { seconds: number; steps: { name: string; seconds: number }[] },
    simBytes?: Uint8Array | null,
    opts?: { showTruth?: boolean },
  ) => {
    try {
      const s = await verifyScenarioBytes(bytes, "live");
      setLiveSim(simBytes ?? null);
      reset(s, { kind: "live", jobSeconds: job.seconds, steps: job.steps });
      if (opts?.showTruth) setShowTruth(true);
      storage.removeItem(ACTIVE_KEY);
    } catch (e) {
      reset(null, {
        kind: "failed",
        source: "live",
        error: (e as Error).message,
        checks: e instanceof ScenarioError ? e.checks : [],
      });
    }
  };
  return (
    <C.Provider
      value={{
        manifest,
        manifestError,
        active,
        execution,
        loading,
        decisions,
        sim,
        showTruth,
        setShowTruth,
        loadFromLibrary: (k, opts) => loadFromLibrary(k, manifest, opts),
        acceptLive,
        liveFailed: (error) => reset(null, { kind: "failed", source: "live", error }),
        decide: (d) => setDecisions((ds) => [...ds.filter((x) => x.key !== d.key), d]),
        clear: () => {
          reset(null, null);
          storage.removeItem(ACTIVE_KEY);
        },
      }}
    >
      {children}
    </C.Provider>
  );
}
