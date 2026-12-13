import { useMemo, useState, type ReactNode } from "react";
import type { ComponentRef, OperatorIncident, Revealed } from "../domain/types";
import { NetworkScene, type Marker } from "../scene/NetworkScene";
import { LAYOUT } from "../scene/layout";
import { COLORS, residualColor } from "../scene/palette";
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
};

export function Workstation({ incident, markers, revealed, side, sceneBanner, intro }: Props) {
  const [selected, setSelected] = useState<ComponentRef | null>(null);
  const [hovered, setHovered] = useState<ComponentRef | null>(null);
  const [timeIndex, setTimeIndex] = useState(incident.time_s.length - 1);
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

  // water motion only where Core gives flow: the flow meters' observed series at the shown sample
  const { flow, flowScale } = useMemo(() => {
    const flow = new Map<ComponentRef, number | null>();
    let flowScale = 0;
    for (const [ref, s] of incident.observed.flow) {
      flow.set(ref, s.v[timeIndex] ?? null);
      for (const v of s.v) if (v !== null) flowScale = Math.max(flowScale, Math.abs(v));
    }
    return { flow, flowScale };
  }, [incident, timeIndex]);
  // a leak is drawn only once it is established: simulator truth shown, leak class, after the injected onset
  const tr = revealed?.truth;
  const leaks =
    tr &&
    tr.family === "leak" &&
    tr.location &&
    tr.start_s !== null &&
    incident.time_s[timeIndex]! >= tr.start_s
      ? [{ ref: tr.location, intensity: tr.severity }]
      : [];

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
        />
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
            <b>Schematic layout, not to scale.</b> Height = elevation × {LAYOUT.elevationScale}; pipe
            thickness grows with diameter (visual only). Water moves only in the {flow.size} pipes with a flow
            meter (Core's observed flow, direction and size at this sample); this 72 h scenario has no flow
            for the other pipes, so their water is drawn still.
            {leaks.length > 0 &&
              " Leak drawn at the pipe midpoint, sized by the injected severity (simulator truth)."}
          </div>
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
        />
      </aside>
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
