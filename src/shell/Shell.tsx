import { useState } from "react";
import { BUILT_PHASE, ROUTES, type RouteId } from "./route";

export function Nav({ route }: { route: RouteId }) {
  return (
    <nav className="nav" aria-label="Experiences">
      {ROUTES.map((r) => (
        <a
          key={r.id}
          href={`#/${r.id}`}
          aria-current={r.id === route ? "page" : undefined}
          className={r.phase > BUILT_PHASE ? "soon" : undefined}
        >
          {r.label}
        </a>
      ))}
    </nav>
  );
}

/** Persistent scenario context. Until a scenario exists (Fault Laboratory, phase 2) it says so plainly. */
export function ScenarioBar({ route, children }: { route: RouteId; children?: React.ReactNode }) {
  const label = ROUTES.find((r) => r.id === route)!.label;
  return (
    <div className="scenario-bar" role="region" aria-label="Scenario">
      {route === "exercise" ? (
        children
      ) : (
        <>
          <span className="sb-item">
            <span className="k">Scenario</span> <b data-testid="scenario-id">none yet</b>
          </span>
          <span className="sb-item">
            <span className="k">Mode</span> <span className="muted">— (a scenario sets it)</span>
          </span>
        </>
      )}
      <span className="sb-item">
        <span className="k">Stage</span> {label}
      </span>
      <button type="button" disabled>
        Restart
      </button>
    </div>
  );
}

const ONBOARDED = "aquascope3d.onboarded.v1";
const CARDS = [
  {
    h: "1 · Create a fault",
    p: "Pick a pipe, the pump or a sensor in the 3D network and inject a fault that AquaScope Core supports there.",
  },
  {
    h: "2 · Watch AquaScope investigate",
    p: "Read Core's diagnosis, its confidence or its decision to abstain, the measurement it asks for and the intervention it proposes, before you see what was injected.",
  },
  {
    h: "3 · Decide, then check",
    p: "Approve or reject the intervention and see Core's simulation of the result. The Evidence Centre lets you check all seven submission claims case by case.",
  },
];

export function Onboarding({ storage = localStorage }: { storage?: Storage }) {
  const [open, setOpen] = useState(() => storage.getItem(ONBOARDED) === null);
  if (!open) return null;
  const close = () => {
    storage.setItem(ONBOARDED, "1");
    setOpen(false);
  };
  return (
    <div className="onboarding" role="dialog" aria-modal="false" aria-label="Welcome">
      <div className="cards">
        {CARDS.map((c) => (
          <section key={c.h} className="card">
            <h2>{c.h}</h2>
            <p>{c.p}</p>
          </section>
        ))}
      </div>
      <p className="muted">
        Everything here is simulated on EPANET Net1 by AquaScope Core. No value is field data.
      </p>
      <div className="actions">
        <a className="button primary" href="#/lab" onClick={close} data-testid="onboarding-create">
          Create a fault
        </a>
        <button type="button" onClick={close}>
          Explore the network first
        </button>
      </div>
    </div>
  );
}

const PLANNED: Partial<Record<RouteId, string>> = {
  lab: "Choose a component in 3D, then one of the faults Core supports there, its severity, model mismatch, start time and seed. Runs live against the local Core copy, or picks the matching pre-generated scenario on the public site (labelled as such).",
  investigation:
    "Four stages from Core's real outputs: what happened (telemetry and residuals), what AquaScope thinks (diagnosis, confidence, abstention), what to measure, and what to do.",
  interventions:
    "Core's recommendation against no action and the alternatives, with Approve / Reject, then the before and after state from Core's remediation simulation, including real flow playback.",
  evidence:
    "The seven submission claims, each with its per-case table, independent recomputation, denominators and failures.",
};

export function NotBuilt({ route }: { route: RouteId }) {
  const r = ROUTES.find((x) => x.id === route)!;
  return (
    <main className="screen" aria-label={r.label}>
      <section className="panel narrow">
        <h1>{r.label}</h1>
        <p className="badge">Not built yet · phase {r.phase}</p>
        <p>{PLANNED[route]}</p>
        <p className="muted">
          Nothing on this page is simulated or shown until it is built on AquaScope Core's real outputs.
        </p>
        <a href="#/command">Back to the Command Centre</a>
      </section>
    </main>
  );
}
