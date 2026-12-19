import { OrbitControls } from "@react-three/drei";
import { Canvas, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { PipeDamage } from "../damage/PipeDamage";
import { outward, pipeFrame } from "../damage/geometry";
import { PROV_LABEL, showDimension, type Dimension } from "../damage/record";
import { linkRef, type Network } from "../domain/types";
import { COLORS } from "../scene/palette";
import { useScenario } from "../scenario/ScenarioContext";
import { useSettings } from "../settings/Settings";
import { fmt } from "../ui/format";
import { requestTwinSelection } from "./pending";

/** Fit-to-view and Reset share one camera pose, derived from the pipe's diameter (the segment is drawn, not the whole run). */
function Rig({ diameterMm, token, facingDeg }: { diameterMm: number; token: number; facingDeg: number }) {
  const ctl = useRef<OrbitControlsImpl>(null);
  const { camera, invalidate } = useThree();
  useEffect(() => {
    const { segmentM, radiusM } = pipeFrame(diameterMm);
    const d = Math.max(segmentM * 0.9, radiusM * 6);
    const o = outward(facingDeg);
    camera.position.set(d * 0.35, d * 0.9 * o[1] + d * 0.15, d * 0.9 * o[2]);
    ctl.current?.target.set(0, 0, 0);
    ctl.current?.update();
    invalidate();
  }, [diameterMm, token, facingDeg, camera, invalidate]);
  const { radiusM, segmentM } = pipeFrame(diameterMm);
  return (
    <OrbitControls
      ref={ctl}
      makeDefault
      enablePan
      enableDamping={false}
      minDistance={radiusM * 1.6}
      maxDistance={segmentM * 4}
      onChange={() => invalidate()}
    />
  );
}

const DimRow = ({ k, d, id }: { k: string; d: Dimension; id: string }) => (
  <div className="kv" data-testid={id}>
    <span>{k}</span>
    <b>
      {showDimension(d, 1)} <small className="muted">[{PROV_LABEL[d.provenance]}]</small>
    </b>
  </div>
);

/** Isolated inspection of one pipe, addressed only by Core's canonical link id. */
export function PipeInspect({
  network,
  pipeId,
  onClose,
}: {
  network: Network;
  pipeId: string;
  onClose: () => void;
}) {
  const { active, showTruth, sim } = useScenario();
  const { profile, motion } = useSettings();
  const [token, setToken] = useState(0);
  const [mode, setMode] = useState<"isolated" | "network">("isolated");
  const link = useMemo(
    () => network.links.find((l) => l.id === pipeId && l.type === "pipe"),
    [network, pipeId],
  );
  const nodeId = (ref: string) => ref.replace(/^node:/, "");

  // truth only through the existing reveal switch; the record must be for THIS pipe and THIS scenario
  const revealed = active && showTruth ? active.truth : null;
  const truth = revealed?.damage && revealed.damage.record.pipeId === pipeId ? revealed.damage : null;
  const lead = active?.incident.diagnosis.hypotheses[0];
  const suspected =
    !truth &&
    !!active &&
    active.incident.diagnosis.status !== "INSUFFICIENT_EVIDENCE" &&
    lead?.family === "leak" &&
    !!link &&
    lead.locations.includes(linkRef(link.id));

  useEffect(() => {
    if (mode === "network" && link) {
      requestTwinSelection(linkRef(link.id));
      location.hash = "twin";
    }
  }, [mode, link]);

  if (!link)
    return (
      <main className="screen" aria-label="Pipe inspection" data-testid="pipe-unknown">
        <section className="panel">
          <h1>Pipe “{pipeId}” not found</h1>
          <p className="muted">Core's network has no pipe with this id. Nothing is drawn.</p>
          <button type="button" onClick={onClose}>
            Close
          </button>
        </section>
      </main>
    );

  const flowSim = sim.scenario && showTruth ? sim.scenario : sim.nominal;
  const last = (flowSim?.time_s.length ?? 1) - 1;
  const q = flowSim?.flow.get(link.ref)?.[last];
  const pu = network.units.pressure;
  const pFrom = flowSim?.pressure.get(link.from)?.[last];
  const pTo = flowSim?.pressure.get(link.to)?.[last];
  const D = link.diameter_mm;
  const rec = truth?.record ?? null;

  return (
    <main
      className="screen pipe-inspect"
      aria-label="Pipe inspection"
      data-testid="pipe-inspect"
      data-pipe={link.id}
    >
      <header className="panel-h">
        <h1>Pipe {link.id}</h1>
        <div role="group" aria-label="View mode">
          <button type="button" aria-pressed={mode === "isolated"} onClick={() => setMode("isolated")}>
            Isolated pipe
          </button>{" "}
          <button type="button" aria-pressed={mode === "network"} onClick={() => setMode("network")}>
            Network context
          </button>{" "}
          <button type="button" onClick={() => setToken((t) => t + 1)}>
            Fit to view
          </button>{" "}
          <button type="button" onClick={() => setToken((t) => t + 1)}>
            Reset view
          </button>{" "}
          <button type="button" onClick={onClose} data-testid="pipe-close">
            Close
          </button>
        </div>
      </header>
      <div
        className="pipe-inspect-body"
        style={{ display: "grid", gridTemplateColumns: "minmax(0,1.6fr) minmax(280px,1fr)", gap: 12 }}
      >
        {D === null ? (
          <p className="muted" data-testid="pipe-nogeom">
            No diameter in Core's data: the pipe cannot be drawn to scale.
          </p>
        ) : (
          <div style={{ height: "60vh", minHeight: 320 }}>
            <Canvas
              frameloop="demand"
              dpr={profile.dpr}
              gl={{ antialias: profile.antialias, powerPreference: "high-performance" }}
              key={D}
              camera={{ fov: 36, near: pipeFrame(D).radiusM / 20, far: pipeFrame(D).segmentM * 80 }}
              data-testid="pipe-canvas"
              data-motion={motion ? "yes" : "no"}
            >
              <color attach="background" args={["#10161c"]} />
              <ambientLight intensity={0.8} />
              <directionalLight position={[2, 3, 2]} intensity={1.6} />
              <PipeDamage diameterMm={D} record={rec} suspected={suspected} waterTint={COLORS.observed} />
              <Rig diameterMm={D} token={token} facingDeg={rec?.circumferentialDeg.value ?? 0} />
            </Canvas>
          </div>
        )}
        <section className="panel" aria-label="Pipe details">
          <div className="kv">
            <span>Pipe ID</span>
            <b>{link.id}</b>
          </div>
          <div className="kv">
            <span>Diameter</span>
            <b>{D === null ? "not in Core's data" : `${D} mm`}</b>
          </div>
          <div className="kv">
            <span>Length</span>
            <b>{fmt(link.length_m, "m", 1)}</b>
          </div>
          <div className="kv">
            <span>Material</span>
            <b>not in Core's data</b>
          </div>
          <div className="kv">
            <span>Start node</span>
            <b>{nodeId(link.from)}</b>
          </div>
          <div className="kv">
            <span>End node</span>
            <b>{nodeId(link.to)}</b>
          </div>
          <div className="kv">
            <span>Flow (Core, last sample)</span>
            <b>{q === undefined ? "no Core data" : fmt(q, "L/s", 2)}</b>
          </div>
          <div className="kv">
            <span>Pressure at ends ({pu})</span>
            <b>
              {pFrom === undefined || pTo === undefined
                ? "no Core data"
                : `${pFrom.toFixed(1)} / ${pTo.toFixed(1)}`}
            </b>
          </div>
          <div className="kv">
            <span>Flow sensor</span>
            <b>{link.flowSensor ? "yes" : "no"}</b>
          </div>
          {!active && (
            <p className="muted">Load a scenario to see diagnosis and (after reveal) damage for this pipe.</p>
          )}
          {suspected && lead && (
            <div className="callout" data-testid="pipe-suspected">
              <b>SUSPECTED — NOT CONFIRMED</b>
              <p className="muted">
                Model hypothesis “{lead.label}” (class probability {(lead.classProbability * 100).toFixed(0)}
                %, diagnosis {active!.incident.diagnosis.status.toLowerCase().replace(/_/g, " ")}). No crack
                geometry is drawn and no dimensions are established.
              </p>
              <DimRow
                k="Length"
                id="dim-length"
                d={{ value: null, unit: "mm", provenance: "UNKNOWN", uncertainty: null, source: null }}
              />
              <DimRow
                k="Width"
                id="dim-width"
                d={{ value: null, unit: "mm", provenance: "UNKNOWN", uncertainty: null, source: null }}
              />
            </div>
          )}
          {rec && (
            <div className="callout" data-testid="pipe-damage" data-status={rec.status}>
              <b>{rec.damageType.replace(/_/g, " ")} — SIMULATED, revealed</b>
              <DimRow k="Length" id="dim-length" d={rec.lengthMm} />
              <DimRow k="Width" id="dim-width" d={rec.widthMm} />
              <DimRow k="Depth" id="dim-depth" d={rec.depthMm} />
              <DimRow k="Opening area" id="dim-area" d={rec.areaMm2} />
              <DimRow
                k="Position along pipe"
                id="dim-position"
                d={{
                  ...rec.longitudinalPosition,
                  value:
                    rec.longitudinalPosition.value === null ? null : rec.longitudinalPosition.value * 100,
                  unit: "fraction",
                }}
              />
              <DimRow k="Leak discharge (Core)" id="dim-discharge" d={rec.dischargeLs} />
              <p className="muted">{rec.note}</p>
              {truth?.check.status === "computed" && (
                <p className="muted" data-testid="pipe-consistency">
                  Orifice cross-check: implied Cd {truth.check.impliedCd.toFixed(2)} (
                  {truth.check.consistent ? "plausible" : "outside 0.5–1.0"}). Core's EPANET leak flow is the
                  hydraulic truth; the drawing is a visual representation.
                </p>
              )}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
