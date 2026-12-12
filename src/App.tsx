import { useEffect, useState } from "react";
import { BUILD, shortCommit } from "./buildInfo";
import { EMBEDDED_REGISTRY } from "./contract/embeddedRegistry";
import { loadOperatorPackage } from "./contract/loadOperator";
import type { Result, VerifiedOperator } from "./contract/verify";
import { Player } from "./player/Player";
import { Checks } from "./ui/Checks";

/** First slice: the single registered package. */
const PACKAGE_ID = [...EMBEDDED_REGISTRY.keys()][0]!;

export function App() {
  const [res, setRes] = useState<Result<VerifiedOperator> | null>(null);
  useEffect(() => {
    void loadOperatorPackage(PACKAGE_ID, EMBEDDED_REGISTRY).then(setRes);
  }, []);
  return (
    <div className="app">
      <header className="topbar">
        <span className="brand">
          AquaScope 3D<small>incident investigation · simulated EPANET Net1</small>
        </span>
        {res && (
          <span className={`badge ${res.ok ? "ok" : "fail"}`}>
            {res.ok ? "package verified" : "package rejected"}
          </span>
        )}
        <span className={BUILD.dirty ? "build dirty" : "build"}>
          build {shortCommit(BUILD.commit)}
          {BUILD.dirty ? " · DIRTY BUILD" : ""}
        </span>
      </header>
      {res === null && <p className="screen muted">Loading and verifying package {PACKAGE_ID}…</p>}
      {res?.ok && <Player verified={res.value} operatorChecks={res.checks} />}
      {res && !res.ok && (
        <main className="screen" aria-label="Package rejected">
          <section className="panel">
            <h1>Package rejected</h1>
            <p>{res.error}</p>
            <p className="muted">Nothing from this package is shown. Contact whoever produced it.</p>
            <Checks checks={res.checks} title="Operator package verification" />
          </section>
        </main>
      )}
    </div>
  );
}
