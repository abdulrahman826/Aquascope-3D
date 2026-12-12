import { useState } from "react";
import type { ComponentRef, Network } from "../domain/types";
import { Inspector } from "../panels/Inspector";
import { NetworkScene } from "../scene/NetworkScene";
import { LAYOUT } from "../scene/layout";
import { COLORS, STATES } from "../scene/palette";
import { Onboarding } from "../shell/Shell";
import { Prov } from "../ui/Prov";

const NO_TINT = new Map<ComponentRef, string>();

/** Home: the 3D twin of Net1 (Core's reference network) before any scenario exists. Phase 1 scope: explore, select,
 * inspect. Scenario state colours, telemetry replay and flow playback attach here once scenarios exist (phases 2–4). */
export function CommandCentre({ network }: { network: Network }) {
  const [selected, setSelected] = useState<ComponentRef | null>(null);
  const [hovered, setHovered] = useState<ComponentRef | null>(null);
  const [labels, setLabels] = useState(true);
  const [reset, setReset] = useState(0);
  const [dock, setDock] = useState(true);
  const sensors = network.nodes.filter((n) => n.pressureSensor).length;
  const meters = network.links.filter((l) => l.flowSensor).length;

  return (
    <main className={`command ${dock ? "" : "dock-hidden"}`} aria-label="Command Centre">
      <div className="viewport hero" data-testid="hero-viewport">
        <NetworkScene
          network={network}
          selected={selected}
          hovered={hovered}
          onSelect={setSelected}
          onHover={setHovered}
          sensorTint={NO_TINT}
          markers={[]}
          showLabels={labels}
          resetToken={reset}
        />
        <div className="scene-tools">
          <button type="button" onClick={() => setReset(reset + 1)}>
            Reset view
          </button>
          <label>
            <input type="checkbox" checked={labels} onChange={(e) => setLabels(e.target.checked)} /> Labels
          </label>
          <button
            type="button"
            aria-expanded={dock}
            aria-controls="command-dock"
            onClick={() => setDock(!dock)}
          >
            {dock ? "Hide panel" : "Show panel"}
          </button>
        </div>
        <div className="legend" aria-label="Legend">
          <div>
            <b>EPANET Net1, schematic, not to scale.</b> Height = elevation × {LAYOUT.elevationScale}; pipe
            thickness grows with diameter (visual only).
          </div>
          <div className="legend-row">
            <span>
              <i className="sw ring" style={{ borderColor: COLORS.observed }} /> where Core observes:{" "}
              {sensors} pressure sensors, {meters} flow meters
            </span>
          </div>
          <details>
            <summary>Component states (appear once a scenario exists)</summary>
            <ul className="states" data-testid="state-legend">
              {Object.entries(STATES).map(([k, s]) => (
                <li key={k}>
                  <i
                    className={`sw mark-${s.mark}`}
                    style={{ borderColor: s.color, background: s.mark === "solid" ? s.color : "transparent" }}
                  />{" "}
                  {s.label}
                </li>
              ))}
            </ul>
          </details>
        </div>
      </div>
      {dock && (
        <aside className="side dock" id="command-dock" aria-label="Command Centre panel">
          <section className="panel">
            <h2>No scenario yet</h2>
            <p>
              The network is in its reference state. Create a fault to have AquaScope Core simulate it,
              diagnose it and propose an intervention.
            </p>
            <a className="button primary" href="#/lab">
              Create a fault
            </a>
          </section>
          <Inspector
            network={network}
            selected={selected}
            onSelect={setSelected}
            timeIndex={0}
            revealed={null}
          />
          <section className="panel">
            <h2>Data source</h2>
            <p className="muted">
              Topology, elevations, lengths and diameters: Core's reference network, verified with the
              exercise package against the registry in this build.
            </p>
            <Prov p={network.nodes[0]!.prov} />
          </section>
        </aside>
      )}
      <Onboarding />
    </main>
  );
}
