import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import ROOT_TXT from "../../library/ROOT.txt?raw";
import type { Intervention } from "../domain/types";
import {
  loadLibraryScenario,
  loadManifest,
  ScenarioError,
  type LibraryManifest,
  type LoadedScenario,
} from "./loadScenario";
import type { RemRun } from "./remediation";
import type { SimState } from "./sim";

/** The active library scenario's hydraulic states: Main's nominal model and (simulator truth) the scenario's true
 * network. Both come from the verified package; `scenario` is shown only when the user asks for the fault. */
export type SimLoad = { scenario: SimState | null; nominal: SimState | null; error: string | null };

export const LIBRARY_ROOT = ROOT_TXT.trim();
const ACTIVE_KEY = "aquascope3d.active.v2";

/** How the active scenario came to exist. "failed" keeps the error visible instead of silently falling back.
 * Live runs belong to the twin's live session (src/live), never to this recorded-scenario context. */
export type Execution =
  | { kind: "library"; key: string }
  | { kind: "failed"; source: "library"; error: string; checks?: ScenarioError["checks"] };

/** The operator's decision on one candidate. Results appear only after an approval, from Main's recorded run. */
export type Decision = {
  key: string;
  intervention: Intervention;
  verdict: "approved" | "rejected";
  at: string;
  result: { source: "library"; run: RemRun } | null;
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
  const sim: SimLoad = active
    ? { scenario: active.truthState, nominal: active.nominal, error: null }
    : { scenario: null, nominal: null, error: null };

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
        const s = await loadLibraryScenario(m, key, (u) => fetch(u, { cache: "no-store" }));
        reset(s, { kind: "library", key });
        if (opts?.showTruth) setShowTruth(true);
        try {
          storage.setItem(ACTIVE_KEY, key);
        } catch {
          /* storage unavailable: the scenario simply is not restored after a reload */
        }
      } catch (e) {
        reset(null, {
          kind: "failed",
          source: "library",
          error: (e as Error).message,
          checks: e instanceof ScenarioError ? e.checks : [],
        });
        try {
          storage.removeItem(ACTIVE_KEY);
        } catch {
          /* ignore */
        }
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
        let k: string | null = null;
        try {
          k = storage.getItem(ACTIVE_KEY); // reload restores a library scenario
        } catch {
          k = null;
        }
        if (k && m.scenarios.some((s) => s.key === k)) void loadFromLibrary(k, m);
      })
      .catch((e: Error) => setManifestError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, at start
  }, []);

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
        decide: (d) => setDecisions((ds) => [...ds.filter((x) => x.key !== d.key), d]),
        clear: () => {
          reset(null, null);
          try {
            storage.removeItem(ACTIVE_KEY);
          } catch {
            /* ignore */
          }
        },
      }}
    >
      {children}
    </C.Provider>
  );
}
