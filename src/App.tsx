import { useEffect, useMemo, useState } from "react";
import { BUILD, shortCommit } from "./buildInfo";
import { EMBEDDED_REGISTRY } from "./contract/embeddedRegistry";
import { loadOperatorPackage } from "./contract/loadOperator";
import type { Result, VerifiedOperator } from "./contract/verify";
import { Player } from "./player/Player";
import { Checks } from "./ui/Checks";
import { CommandCentre } from "./command/CommandCentre";
import { useRoute } from "./shell/route";
import { EvidenceCentre } from "./evidence/EvidenceCentre";
import { Interventions } from "./interventions/Interventions";
import { Investigation } from "./investigate/Investigation";
import { FaultLab } from "./lab/FaultLab";
import { LiveProvider } from "./live/LiveContext";
import { ReferenceProvider, referenceFrom } from "./scenario/reference";
import { Twin } from "./twin/Twin";
import { ScenarioProvider } from "./scenario/ScenarioContext";
import { Nav, ScenarioBar } from "./shell/Shell";
import { DisplaySettings, SettingsProvider } from "./settings/Settings";

/** The Operator Exercise package (also the source of Core's reference network for the Command Centre). */
const PACKAGE_ID = [...EMBEDDED_REGISTRY.keys()][0]!;

export function App() {
  const route = useRoute();
  const pkgRoute = route === "twin" || route === "command" || route === "exercise"; // need the verified package
  const [res, setRes] = useState<Result<VerifiedOperator> | null>(null);
  useEffect(() => {
    void loadOperatorPackage(PACKAGE_ID, EMBEDDED_REGISTRY).then(setRes);
  }, []);
  // Main's reference network and nominal model, from the verified exercise package (works without Main running)
  const reference = useMemo(() => (res?.ok ? referenceFrom(res.value) : null), [res]);
  return (
    <SettingsProvider>
      <ScenarioProvider>
        <LiveProvider>
          {route === "twin" ? (
            reference ? (
              <ReferenceProvider value={reference}>
                <Twin />
              </ReferenceProvider>
            ) : (
              <main className="screen" aria-label="3D water network">
                <p className="muted">
                  {res ? `Package rejected: ${res.ok ? "" : res.error}` : "Loading the network…"}
                </p>
              </main>
            )
          ) : (
            <div className="app">
              <header className="topbar">
                <span className="brand">
                  AquaScope 3D<small>operator workstation · simulated EPANET Net1</small>
                </span>
                <Nav route={route} />
                <DisplaySettings />
                <span className={BUILD.dirty ? "build dirty" : "build"}>
                  build {shortCommit(BUILD.commit)}
                  {BUILD.dirty ? " · DIRTY BUILD" : ""}
                </span>
              </header>
              <ScenarioBar route={route}>
                <span className="sb-item">
                  <span className="k">Exercise</span>{" "}
                  <b>{res?.ok ? res.value.incident.displayLabel : PACKAGE_ID}</b>
                </span>
                <span className="sb-item">
                  <span className="k">Mode</span> recorded package
                  {res?.ok && ` · Main ${shortCommit(res.value.incident.core.commit)}`}
                </span>
                {res && (
                  <span className={`badge ${res.ok ? "ok" : "fail"}`}>
                    {res.ok ? "package verified" : "package rejected"}
                  </span>
                )}
              </ScenarioBar>
              {res === null && pkgRoute && (
                <p className="screen muted">Loading and verifying package {PACKAGE_ID}…</p>
              )}
              {res && !res.ok && pkgRoute && (
                <main className="screen" aria-label="Package rejected">
                  <section className="panel">
                    <h1>Package rejected</h1>
                    <p>{res.error}</p>
                    <p className="muted">Nothing from this package is shown. Contact whoever produced it.</p>
                    <Checks checks={res.checks} title="Operator package verification" />
                  </section>
                </main>
              )}
              {res?.ok && route === "command" && reference && (
                <ReferenceProvider value={reference}>
                  <CommandCentre network={res.value.incident.network} />
                </ReferenceProvider>
              )}
              {res?.ok && route === "exercise" && <Player verified={res.value} operatorChecks={res.checks} />}
              {route === "lab" && <FaultLab />}
              {route === "investigation" && <Investigation />}
              {route === "interventions" && <Interventions />}
              {route === "evidence" && <EvidenceCentre />}
            </div>
          )}
        </LiveProvider>
      </ScenarioProvider>
    </SettingsProvider>
  );
}
