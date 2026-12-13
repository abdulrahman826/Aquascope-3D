import { useMemo, useState, type ReactNode } from "react";
import type { ComponentRef, OperatorIncident, Revealed } from "../domain/types";
import { IntroduceLeak } from "../lab/IntroduceLeak";
import { NetworkScene, type Marker } from "../scene/NetworkScene";
import { LAYOUT } from "../scene/layout";
import { COLORS, magnitudeColor, residualColor } from "../scene/palette";
import type { SceneView } from "../scene/pipes";
import type { SimLoad } from "../scenario/ScenarioContext";
import { maxAbs, type SimState } from "../scenario/sim";
import { Inspector } from "../panels/Inspector";
import { Timeline } from "../timeline/Timeline";
import { clock } from "./format";

type Props = {
  incident: OperatorIncident;
  markers: Marker[];
  revealed: Revealed | null;
  side: ReactNode;
  sceneBanner?: ReactNode;
  intro?: boolean;
  /** Core's full hydraulic state (library/sim); absent = flow meters only (e.g. the Operator Exercise) */
  sim?: SimLoad;
  /** pipes Core accepts a leak on: shows "Introduce leak" in the inspector */
  leakPipes?: string[];
  initialSelected?: ComponentRef | null;
  initialTime?: number;
};

/** What the water and pressure colours show. Measured: the 2 flow meters only (what operators see). Normal network:
 * Core's nominal model of Net1, no fault (expected flow; reveals nothing about the scenario). With the fault: Core's
 * clean simulation of this scenario, i.e. simulator truth, offered only once the injected fault is shown. */
export type WaterState = "measured" | "baseline" | "fault";
export type ColourMode = "sensors" | "pressure" | "change";
const WATER_TEXT: Record<WaterState, string> = {
  measured: "Measured",
  baseline: "Normal network",
  fault: "With the fault",
};

export function Workstation({
  incident,
  markers,
  revealed,
  side,
  sceneBanner,
  intro,
  sim,
  leakPipes,
  initialSelected,
  initialTime,
}: Props) {
  const [selected, setSelected] = useState<ComponentRef | null>(initialSelected ?? null);
  const [hovered, setHovered] = useState<ComponentRef | null>(null);
  const [timeIndex, setTimeIndex] = useState(initialTime ?? incident.time_s.length - 1);
  const [view, setView] = useState<SceneView>("infrastructure");
  const [waterPick, setWater] = useState<WaterState | null>(null);
  const [colourPick, setColour] = useState<ColourMode>("sensors");
  const [leakFor, setLeakFor] = useState<ComponentRef | null>(null);
  const [labels, setLabels] = useState(true);
  const [reset, setReset] = useState(0);
  // initial state only: collapsed on narrow screens, where it would cover the network
  const [legendOpen] = useState(() => !window.matchMedia("(max-width: 900px)").matches);

  const sensorTint = useMemo(() => {
    const m = new Map<ComponentRef, string>();
    const res = (o: (number | null)[], n: (number | null)[] | undefined) =>
      o[timeIndex] == null || n?.[timeIndex] == null ? null : o[timeIndex]! - n[timeIndex]!;
    for (const [ref, s] of incident.observed.pressure)
      m.set(ref, residualColor(res(s.v, incident.nominal.pressure.get(ref)?.v), 6));
    for (const [ref, s] of incident.observed.flow)
      m.set(ref, residualColor(res(s.v, incident.nominal.flow.get(ref)?.v), 3));
    return m;
  }, [incident, timeIndex]);

  // which states exist: the fault simulation only once the injected fault is shown (it is simulator truth)
  const avail: Record<WaterState, SimState | null | true> = {
    measured: true,
    baseline: sim?.nominal ?? null,
    fault: revealed ? (sim?.scenario ?? null) : null,
  };
  const water: WaterState =
    waterPick && avail[waterPick]
      ? waterPick
      : avail.fault
        ? "fault"
        : avail.baseline
          ? "baseline"
          : "measured";
  const state = water === "measured" ? null : (avail[water] as SimState);
  const colour: ColourMode = colourPick === "change" && !avail.fault ? "sensors" : colourPick;

  // flow per link at the shown sample, from the chosen source only; one speed scale for every source of this
  // scenario so "normal" and "with the fault" compare directly
  const { flow, flowScale } = useMemo(() => {
    const flow = new Map<ComponentRef, number | null>();
    let flowScale = 0;
    for (const [ref, s] of incident.observed.flow) {
      if (!state) flow.set(ref, s.v[timeIndex] ?? null);
      for (const v of s.v) if (v !== null) flowScale = Math.max(flowScale, Math.abs(v));
    }
    for (const st of [sim?.nominal, revealed ? sim?.scenario : null])
      if (st) flowScale = Math.max(flowScale, maxAbs(st));
    if (state) for (const [ref, v] of state.flow) flow.set(ref, v[timeIndex] ?? null);
    return { flow, flowScale };
  }, [incident, timeIndex, state, sim, revealed]);

  // junction colours: absolute pressure of the chosen source, or the fault's change against the normal network
  const { nodeColor, pRange } = useMemo(() => {
    const m = new Map<ComponentRef, string>();
    if (colour === "sensors") return { nodeColor: undefined, pRange: null };
    if (colour === "change" && sim?.scenario && sim.nominal) {
      for (const [ref, v] of sim.scenario.pressure) {
        const base = sim.nominal.pressure.get(ref)?.[timeIndex];
        m.set(ref, residualColor(base === undefined ? null : v[timeIndex]! - base, 6));
      }
      return { nodeColor: m, pRange: null };
    }
    const src: Map<ComponentRef, (number | null)[]> = state
      ? state.pressure
      : new Map([...incident.observed.pressure].map(([r, s]) => [r, s.v]));
    const all = [...src.values()].flat().filter((x): x is number => x !== null);
    const lo = Math.min(...all),
      hi = Math.max(...all);
    for (const [ref, v] of src) {
      const x = v[timeIndex];
      m.set(ref, magnitudeColor(x === null || x === undefined ? null : (x - lo) / (hi - lo || 1)));
    }
    return { nodeColor: m, pRange: [lo, hi] as const };
  }, [colour, sim, state, incident, timeIndex]);

  // a leak is drawn only once it is established: simulator truth shown, leak class, after the injected onset; never
  // on the normal network
  const tr = revealed?.truth;
  const leaks =
    water !== "baseline" &&
    tr &&
    tr.family === "leak" &&
    tr.location &&
    tr.start_s !== null &&
    incident.time_s[timeIndex]! >= tr.start_s
      ? [{ ref: tr.location, intensity: tr.severity }]
      : [];
  const nMoving = water === "measured" ? incident.observed.flow.size : flow.size;

  return (
    <div className={`workstation ${revealed ? "wide-side" : ""}`}>
      <div className={`viewport ${revealed ? "simulator-frame" : ""}`}>
        {sceneBanner}
        <NetworkScene
          network={incident.network}
          selected={selected}
          hovered={hovered}
          onSelect={setSelected}
          onHover={setHovered}
          sensorTint={sensorTint}
          markers={markers}
          showLabels={labels}
          resetToken={reset}
          flow={flow}
          flowScale={flowScale}
          leaks={leaks}
          intro={intro ?? false}
          view={view}
          {...(nodeColor ? { nodeColor } : {})}
        />
        <div className="scene-modes" role="toolbar" aria-label="View options">
          <Seg
            label="View"
            value={view}
            set={setView}
            options={[
              ["infrastructure", "Infrastructure", "Steel pipes with the water visible through the wall"],
              [
                "underground",
                "Underground",
                "Illustrative ground cutaway around the network (not geography: Net1's layout is schematic)",
              ],
              ["schematic", "Schematic", "Plan view, opaque pipes: for reading the topology"],
              ["xray", "X-ray", "Pipe walls nearly clear: the water inside is the subject"],
            ]}
          />
          <Seg
            label="Water"
            value={water}
            set={setWater}
            options={(["measured", "baseline", "fault"] as const).map((k) => [
              k,
              WATER_TEXT[k],
              k === "measured"
                ? "Only the 2 flow meters: what an operator sees"
                : k === "baseline"
                  ? sim?.nominal
                    ? "Core's model of the normal network (no fault): expected flow in every pipe"
                    : (sim?.error ?? "loading Core's model…")
                  : avail.fault
                    ? "Core's simulation of this scenario, every pipe (simulator truth)"
                    : revealed
                      ? (sim?.error ?? "loading Core's simulation…")
                      : "Show the injected fault first: this is simulator truth",
              !avail[k],
            ])}
          />
          <Seg
            label="Colour"
            value={colour}
            set={setColour}
            options={[
              ["sensors", "Sensors", "Sensor housings coloured by observed − Core model"],
              ["pressure", "Pressure", "Junctions coloured by pressure from the water source chosen"],
              [
                "change",
                "Change",
                avail.fault
                  ? "Junction pressure with the fault minus the normal network (both Core)"
                  : "Needs the fault simulation (show the injected fault)",
                !avail.fault,
              ],
            ]}
          />
        </div>
        <div className="scene-time" data-testid="scene-time" data-sample={timeIndex + 1} aria-live="off">
          {clock(incident.time_s[timeIndex]!)} · sample {timeIndex + 1}/{incident.time_s.length}
        </div>
        <div className="scene-tools">
          <button type="button" onClick={() => setReset(reset + 1)}>
            Reset view
          </button>
          <label>
            <input type="checkbox" checked={labels} onChange={(e) => setLabels(e.target.checked)} /> Labels
          </label>
        </div>
        <details className="legend" aria-label="Legend" open={legendOpen}>
          <summary>Legend</summary>
          <div>
            <b>Schematic layout, not to scale.</b>
            {view === "underground" && " The ground cutaway is illustrative, not a real place."} Height =
            elevation × {LAYOUT.elevationScale}; pipe thickness grows with diameter (visual only).{" "}
            <span data-testid="water-source">
              {water === "measured"
                ? `Water moves only in the ${nMoving} pipes with a flow meter (observed flow at this sample); Core's package has no measured flow for the other pipes, so their water is drawn still.`
                : water === "baseline"
                  ? "Water in every pipe from Core's model of the normal network (no fault): expected flow, simulated, not measured."
                  : "Water in every pipe from Core's clean simulation of this scenario (simulator truth): simulated, not measured."}
            </span>{" "}
            Direction from the sign, speed from the size (square-root scale); under 0.05 L/s it is still.
            {leaks.length > 0 &&
              " Leak drawn at the pipe midpoint, sized by the injected severity (simulator truth)."}
          </div>
          {colour === "pressure" && pRange && (
            <div className="legend-row" data-testid="pressure-legend">
              <span>
                <i className="sw" style={{ background: magnitudeColor(0) }} /> {pRange[0].toFixed(1)} m
              </span>
              <span>
                <i className="sw" style={{ background: magnitudeColor(1) }} /> {pRange[1].toFixed(1)} m
              </span>
              <span>
                (junction pressure,{" "}
                {water === "measured" ? "observed at the 4 sensor junctions only" : WATER_TEXT[water]})
              </span>
            </div>
          )}
          {colour === "change" && (
            <div className="legend-row">
              <span>
                <i className="sw" style={{ background: residualColor(-6) }} /> lower with the fault
              </span>
              <span>
                <i className="sw" style={{ background: residualColor(0) }} /> unchanged
              </span>
              <span>(junction pressure, fault − normal network, both Core; ±6 m full scale)</span>
            </div>
          )}
          <div className="legend-row">
            <span>
              <i className="sw" style={{ background: residualColor(-6) }} /> below model
            </span>
            <span>
              <i className="sw" style={{ background: residualColor(0) }} /> ≈ model
            </span>
            <span>
              <i className="sw" style={{ background: residualColor(6) }} /> above model
            </span>
            <span>(sensor residual vs Core nominal model at the selected time)</span>
          </div>
          <div className="legend-row">
            <span>
              <i className="sw ring" style={{ borderColor: COLORS.model }} /> AI hypothesis / recommendation
            </span>
            <span>
              <i className="sw ring" style={{ borderColor: COLORS.observed }} /> simulated measurement
            </span>
            {revealed && (
              <span>
                <i className="sw ring" style={{ borderColor: COLORS.truth }} /> simulator truth
              </span>
            )}
          </div>
        </details>
      </div>
      <aside className="side">
        {side}
        <Inspector
          network={incident.network}
          incident={incident}
          selected={selected}
          onSelect={setSelected}
          timeIndex={timeIndex}
          revealed={revealed}
          sim={state ? { label: WATER_TEXT[water], state } : null}
          {...(leakPipes ? { leakPipes, onIntroduceLeak: setLeakFor } : {})}
        />
      </aside>
      {leakFor && (
        <IntroduceLeak
          pipe={leakFor}
          time_s={incident.time_s[timeIndex] ?? null}
          onClose={() => setLeakFor(null)}
        />
      )}
      <Timeline
        incident={incident}
        timeIndex={timeIndex}
        setTimeIndex={setTimeIndex}
        selected={selected}
        onSelect={setSelected}
      />
    </div>
  );
}

/** Small segmented control: one choice of a few, each with a plain-language title. */
function Seg<T extends string>({
  label,
  value,
  set,
  options,
}: {
  label: string;
  value: T;
  set: (v: T) => void;
  options: readonly (readonly [T, string, string, boolean?])[];
}) {
  return (
    <div className="seg-ctl" role="group" aria-label={label}>
      <span className="seg-label">{label}</span>
      {options.map(([k, text, title, disabled]) => (
        <button
          key={k}
          type="button"
          aria-pressed={value === k}
          disabled={disabled ?? false}
          title={title}
          onClick={() => set(k)}
        >
          {text}
        </button>
      ))}
    </div>
  );
}
