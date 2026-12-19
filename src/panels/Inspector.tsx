import type { ComponentRef, Network, OperatorIncident, Revealed } from "../domain/types";
import type { SimState } from "../scenario/sim";
import { Prov } from "../ui/Prov";
import { clock, fmt, pct, refLabel, yesNo } from "../ui/format";

type Props = {
  network: Network;
  /** absent in the Command Centre before any scenario exists: reference data only */
  incident?: OperatorIncident | undefined;
  selected: ComponentRef | null;
  onSelect: (r: ComponentRef | null) => void;
  timeIndex: number;
  revealed: Revealed | null;
  /** Core's simulated state the 3D view is showing (normal network or this scenario); values labelled simulated */
  sim?: { label: string; state: SimState } | null;
  /** pipes Core accepts a leak on; with onIntroduceLeak shows the action for those pipes */
  leakPipes?: string[];
  onIntroduceLeak?: (r: ComponentRef) => void;
};

function Row({ k, v, vis }: { k: string; v: string; vis?: string }) {
  return (
    <div className="kv" data-visibility={vis ?? "reference"}>
      <span className="k">{k}</span>
      <span className="v">{v}</span>
    </div>
  );
}

export function Inspector({
  network: net,
  incident,
  selected,
  onSelect,
  timeIndex,
  revealed,
  sim,
  leakPipes,
  onIntroduceLeak,
}: Props) {
  const node = net.nodes.find((n) => n.ref === selected);
  const link = net.links.find((l) => l.ref === selected);
  const t = incident?.time_s[timeIndex] ?? 0;
  const obsP = selected ? incident?.observed.pressure.get(selected) : undefined;
  const nomP = selected ? incident?.nominal.pressure.get(selected) : undefined;
  const obsF = selected ? incident?.observed.flow.get(selected) : undefined;
  const nomF = selected ? incident?.nominal.flow.get(selected) : undefined;
  const hyps =
    selected && incident ? incident.diagnosis.hypotheses.filter((h) => h.locations.includes(selected)) : [];
  const hidden = selected && revealed ? revealed.hiddenPressure.get(selected) : undefined;
  const all = [...net.nodes, ...net.links];
  const simF = selected ? sim?.state.flow.get(selected)?.[timeIndex] : undefined;
  const simP = selected ? sim?.state.pressure.get(selected)?.[timeIndex] : undefined;

  return (
    <section className="panel inspector" aria-label="Component inspector">
      <header className="panel-h">
        <h2>Inspector</h2>
        <label className="sr-label">
          <span>Component</span>
          <select
            aria-label="Select component"
            value={selected ?? ""}
            onChange={(e) => onSelect(e.target.value === "" ? null : (e.target.value as ComponentRef))}
          >
            <option value="">— none —</option>
            {all.map((c) => (
              <option key={c.ref} value={c.ref}>
                {c.type} {c.id} ({c.ref})
              </option>
            ))}
          </select>
        </label>
      </header>
      {!node && !link && <p className="muted">Select a component in the network or from the list.</p>}
      {node && (
        <div data-testid="inspector-body">
          <h3>
            {node.type} {node.id} <code className="ref">{node.ref}</code>
          </h3>
          <Row k="Type" v={node.type} />
          <Row k="Elevation" v={fmt(node.elevation_m, "m", 2)} />
          <Row k="Schematic position" v={`x ${node.x}, y ${node.y} (schematic units, not to scale)`} />
          <Row k="Pressure sensor" v={yesNo(node.pressureSensor)} />
          <div className="kv" data-testid="connections">
            <span className="k">Connected to</span>
            <span className="v">
              {net.links
                .filter((l) => l.from === node.ref || l.to === node.ref)
                .map((l) => (
                  <button key={l.ref} type="button" className="link-btn" onClick={() => onSelect(l.ref)}>
                    {l.type} {l.id} → {refLabel(l.from === node.ref ? l.to : l.from)}
                  </button>
                ))}
            </span>
          </div>
          <Prov p={node.prov} />
        </div>
      )}
      {link && (
        <div data-testid="inspector-body">
          <h3>
            {link.type} {link.id} <code className="ref">{link.ref}</code>
          </h3>
          <Row k="Type" v={link.type} />
          <div className="kv" data-testid="connections">
            <span className="k">From → to</span>
            <span className="v">
              <button type="button" className="link-btn" onClick={() => onSelect(link.from)}>
                {refLabel(link.from)}
              </button>{" "}
              →{" "}
              <button type="button" className="link-btn" onClick={() => onSelect(link.to)}>
                {refLabel(link.to)}
              </button>
            </span>
          </div>
          <Row k="Length" v={fmt(link.length_m, "m", 1)} />
          <Row
            k="Diameter"
            v={link.diameter_mm === null ? "not provided (pump)" : fmt(link.diameter_mm, "mm", 0)}
          />
          <Row k="Material, roughness" v="not in Core's network data" />
          <Row k="Flow meter" v={link.flowSensor ? "yes" : "no: Core has no measured flow for this pipe"} />
          <Prov p={link.prov} />
          {onIntroduceLeak && link.type === "pipe" && (
            <div className="inspector-action">
              {leakPipes?.includes(link.id) ? (
                <button
                  type="button"
                  className="primary"
                  onClick={() => onIntroduceLeak(link.ref)}
                  data-testid="introduce-leak-open"
                >
                  Introduce leak…
                </button>
              ) : (
                <p className="foot">
                  Core does not accept a leak on this pipe
                  {link.id === "110" ? " (the tank riser)" : ""}.
                </p>
              )}
            </div>
          )}
        </div>
      )}
      {sim && (simF !== undefined || simP !== undefined) && (
        <div className="block simulated" data-visibility={sim.state.kind} data-testid="inspector-sim">
          <h4>
            Core simulation · {sim.label} · {clock(t)}
          </h4>
          {simF !== undefined && link && (
            <Row
              vis={sim.state.kind}
              k="Flow (simulated)"
              v={`${fmt(simF, "L/s")} ${Math.abs(simF) < 0.05 ? "(still)" : simF > 0 ? `→ towards ${refLabel(link.to)}` : `→ towards ${refLabel(link.from)}`}`}
            />
          )}
          {simP !== undefined && (
            <Row vis={sim.state.kind} k="Pressure (simulated)" v={fmt(simP, net.units.pressure)} />
          )}
          <Prov p={sim.state.prov} />
          <p className="foot">Simulated by Core, not a sensor reading.</p>
        </div>
      )}
      {(obsP || obsF) && (
        <div className="block observed" data-visibility="observed">
          <h4>Observed at {clock(t)}</h4>
          {obsP && (
            <Row vis="observed" k="Pressure (observed)" v={fmt(obsP.v[timeIndex], net.units.pressure)} />
          )}
          {nomP && (
            <Row vis="model_output" k="Core nominal model" v={fmt(nomP.v[timeIndex], net.units.pressure)} />
          )}
          {obsP && nomP && (
            <Row
              vis="model_output"
              k="Residual (observed − nominal)*"
              v={
                obsP.v[timeIndex] == null || nomP.v[timeIndex] == null
                  ? "not provided"
                  : fmt(obsP.v[timeIndex]! - nomP.v[timeIndex]!, net.units.pressure)
              }
            />
          )}
          {obsF && <Row vis="observed" k="Flow (observed)" v={fmt(obsF.v[timeIndex], "L/s")} />}
          {nomF && <Row vis="model_output" k="Core nominal model" v={fmt(nomF.v[timeIndex], "L/s")} />}
          {obsF && nomF && (
            <Row
              vis="model_output"
              k="Residual (observed − nominal)*"
              v={
                obsF.v[timeIndex] == null || nomF.v[timeIndex] == null
                  ? "not provided"
                  : fmt(obsF.v[timeIndex]! - nomF.v[timeIndex]!, "L/s")
              }
            />
          )}
          <Prov p={(obsP ?? obsF)!.prov} />
          <p className="foot">* computed here from the two package values above; not a leak effect.</p>
        </div>
      )}
      {hyps.length > 0 && (
        <div className="block model" data-visibility="model_output">
          <h4>AI hypotheses naming this component</h4>
          {hyps.map((h) => (
            <Row
              key={h.eventClass}
              vis="model_output"
              k={h.label}
              v={`class probability ${pct(h.classProbability)}`}
            />
          ))}
          <Prov p={incident!.diagnosis.prov} />
        </div>
      )}
      {hidden && (
        <div className="block truth" data-visibility="simulator_truth">
          <h4>SIMULATOR VIEW · hidden clean pressure at {clock(t)}</h4>
          <Row
            vis="simulator_truth"
            k="Pressure (simulator truth)"
            v={fmt(hidden.v[timeIndex], net.units.pressure)}
          />
          <Prov p={hidden.prov} />
        </div>
      )}
      {revealed && node && node.type !== "junction" && (
        <p className="muted" data-visibility="simulator_truth">
          No hidden-state pressure for {node.type}s: Core provides junction pressures only.
        </p>
      )}
    </section>
  );
}
