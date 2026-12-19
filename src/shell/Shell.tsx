import { useState } from "react";
import { FAULTS } from "../lab/faults";
import { useScenario } from "../scenario/ScenarioContext";
import { ROUTES, type RouteId } from "./route";

export function Nav({ route }: { route: RouteId }) {
  return (
    <nav className="nav" aria-label="Experiences">
      {ROUTES.filter((r) => r.id !== "pipe").map((r) => (
        <a key={r.id} href={`#/${r.id}`} aria-current={r.id === route ? "page" : undefined}>
          {r.label}
        </a>
      ))}
    </nav>
  );
}

/** Persistent scenario context: which scenario is active, how it was produced, and a way to clear it. */
export function ScenarioBar({ route, children }: { route: RouteId; children?: React.ReactNode }) {
  const label = ROUTES.find((r) => r.id === route)!.label;
  const { active, execution, clear } = useScenario();
  return (
    <div className="scenario-bar" role="region" aria-label="Scenario">
      {route === "exercise" ? (
        children
      ) : (
        <>
          <span className="sb-item">
            <span className="k">Scenario</span>{" "}
            <b data-testid="scenario-id">
              {active
                ? `${FAULTS[active.spec.event_class]?.label ?? active.spec.event_class}${active.spec.location ? ` · ${active.spec.location}` : ""} (${active.key})`
                : "none yet"}
            </b>
          </span>
          <span className="sb-item">
            <span className="k">Mode</span>{" "}
            <span data-testid="scenario-mode">
              {execution?.kind === "library"
                ? `pre-generated · Core ${active!.coreCommit.slice(0, 7)}`
                : execution?.kind === "live"
                  ? `live · local Core copy ${active!.coreCommit.slice(0, 7)}`
                  : execution?.kind === "failed"
                    ? "last run failed"
                    : "—"}
            </span>
          </span>
        </>
      )}
      <span className="sb-item">
        <span className="k">Stage</span> {label}
      </span>
      {route !== "exercise" && active && (
        <button type="button" onClick={clear}>
          Clear scenario
        </button>
      )}
    </div>
  );
}

const ONBOARDED = "aquascope3d.onboarded.v1";
const CARDS = [
  {
    h: "1 · Create a fault",
    p: "Choose a fault AquaScope Core supports and where it happens: a pipe, the pump, a junction or a pressure sensor.",
  },
  {
    h: "2 · Watch AquaScope investigate",
    p: "Read Core's diagnosis, its confidence or its decision to abstain, the measurement it asks for and the intervention it proposes, before you see what was injected.",
  },
  {
    h: "3 · Decide, then check",
    p: "Approve or reject the intervention and see Core's simulation of the result. The Evidence Centre shows Core's published results, their limits and the individual test cases.",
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
