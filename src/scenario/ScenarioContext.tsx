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
  showTruth: boolean;
  setShowTruth: (b: boolean) => void;
  loadFromLibrary: (key: string) => Promise<void>;
  acceptLive: (
    bytes: Uint8Array,
    job: { seconds: number; steps: { name: string; seconds: number }[] },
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

  const reset = (s: LoadedScenario | null, e: Execution | null) => {
    setActive(s);
    setExecution(e);
    setDecisions([]);
    setShowTruth(false);
  };
  const loadFromLibrary = useCallback(
    async (key: string, m = manifest) => {
      if (!m) return;
      setLoading(key);
      try {
        const s = await loadLibraryScenario(m, key);
        reset(s, { kind: "library", key });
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
  ) => {
    try {
      const s = await verifyScenarioBytes(bytes, "live");
      reset(s, { kind: "live", jobSeconds: job.seconds, steps: job.steps });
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
        showTruth,
        setShowTruth,
        loadFromLibrary: (k) => loadFromLibrary(k),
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
