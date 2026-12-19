import { useMemo, useState } from "react";
import type { ComponentRef, Network } from "../domain/types";
import type { RemRun } from "../scenario/remediation";
import { NetworkScene } from "../scene/NetworkScene";
import { magnitudeColor } from "../scene/palette";
import { NEGLIGIBLE_L_S } from "../scene/pipes";
import { refLabel } from "../ui/format";

const W = 600,
  H = 70;
function Lines({
  t,
  a,
  b,
  unit,
  title,
}: {
  t: number[];
  a: number[];
  b: number[] | null;
  unit: string;
  title: string;
}) {
  const vs = [...a, ...(b ?? [])];
  const lo = Math.min(...vs),
    hi = Math.max(...vs),
    span = hi - lo || 1;
  const d = (v: number[]) =>
    v
      .map(
        (y, i) =>
          `${i ? "L" : "M"}${((i / (t.length - 1)) * W).toFixed(1)},${(H - 4 - ((y - lo) / span) * (H - 8)).toFixed(1)}`,
      )
      .join("");
  return (
    <figure className="mini-chart">
      <figcaption>
        {title}{" "}
        <span className="muted">
          ({lo.toFixed(2)}–{hi.toFixed(2)} {unit})
        </span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={title}>
        {b && <path d={d(b)} className="line without" />}
        <path d={d(a)} className="line with" />
      </svg>
    </figure>
  );
}

/** Before/after on Core's 96 h pressure-driven remediation run. Separate from the 72 h scenario timeline: never merged. */
export function RemediationView({
  network,
  run,
  none,
}: {
  network: Network;
  run: RemRun;
  none: RemRun | null;
}) {
  const s = run.series!;
  const [which, setWhich] = useState<"with" | "without">("with");
  const [i, setI] = useState(s.time_h.length - 1);
  const [sel, setSel] = useState<ComponentRef | null>(null);
  const [hov, setHov] = useState<ComponentRef | null>(null);
  const [labels, setLabels] = useState(false);
  const cur = which === "with" || !none?.series ? s : none.series;
  const { linkColor, nodeColor, pMax, fMax, flow, leaks } = useMemo(() => {
    const pAll = [...s.pressure.values(), ...(none?.series ? none.series.pressure.values() : [])].flat();
    const fAll = [...s.flow.values(), ...(none?.series ? none.series.flow.values() : [])]
      .flat()
      .map(Math.abs);
    const pMax = Math.max(...pAll),
      pMin = Math.min(...pAll),
      fMax = Math.max(...fAll);
    const linkColor = new Map(
      [...cur.flow].map(([r, v]) => [r, magnitudeColor(Math.abs(v[i]!) / (fMax || 1))]),
    );
    const nodeColor = new Map(
      [...cur.pressure].map(([r, v]) => [r, magnitudeColor((v[i]! - pMin) / (pMax - pMin || 1))]),
    );
    const flow = new Map([...cur.flow].map(([r, v]) => [r, v[i] ?? null]));
    // Core's leak model: derived leak links' outflow at this time (L/s), scaled by the run's largest outflow
    const lAll = [...s.derived, ...(none?.series?.derived ?? [])].flatMap((d) => d.v.map(Math.abs));
    const lMax = Math.max(0, ...lAll);
    const leaks = cur.derived
      .filter((d) => Math.abs(d.v[i] ?? 0) >= NEGLIGIBLE_L_S)
      .map((d) => ({ ref: d.of, intensity: lMax ? Math.sqrt(Math.abs(d.v[i]!) / lMax) : 0 }));
    return { linkColor, nodeColor, pMax, fMax, flow, leaks };
  }, [s, none, cur, i]);
  const focus = sel && cur.pressure.has(sel) ? sel : ([...cur.pressure.keys()][0] as ComponentRef);
  const tIv = 72;
  return (
    <section
      className="panel remediation"
      aria-label="Remediation verification view"
      data-visibility="simulator_truth"
    >
      <h2>Before / after on Core's 96 h remediation simulation</h2>
      <p className="foot">
        Separate timeline from the 72 h scenario: Core re-simulates 0–96 h with pressure-driven demand and
        applies the intervention at {tIv} h. Shown: {s.time_h[0]}–{s.time_h[s.time_h.length - 1]} h. Colours
        are Core's simulated junction pressure and |pipe flow| (light = higher); water moves in the direction
        of Core's simulated flow, faster for larger flow, and is still below {NEGLIGIBLE_L_S} L/s. A leak is
        drawn while Core's leak model has outflow, at the pipe midpoint. Nothing is interpolated.
      </p>
      <div className="seg" role="radiogroup" aria-label="Which run">
        <button type="button" role="radio" aria-checked={which === "with"} onClick={() => setWhich("with")}>
          With intervention
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={which === "without"}
          disabled={!none?.series}
          onClick={() => setWhich("without")}
        >
          Without (no action)
        </button>
      </div>
      <label className="inline-check">
        <input type="checkbox" checked={labels} onChange={(e) => setLabels(e.target.checked)} /> Labels
      </label>
      <div className="viewport small">
        <NetworkScene
          network={network}
          selected={sel}
          hovered={hov}
          onSelect={setSel}
          onHover={setHov}
          sensorTint={new Map()}
          markers={[]}
          showLabels={labels}
          resetToken={0}
          linkColor={linkColor}
          nodeColor={nodeColor}
          closed={new Set(which === "with" ? s.closed : [])}
          flow={flow}
          flowScale={fMax}
          leaks={leaks}
        />
      </div>
      <label className="field">
        <span data-testid="rem-time">
          {cur.time_h[i]!.toFixed(1)} h{" "}
          {cur.time_h[i]! >= tIv ? "(after intervention time)" : "(before intervention time)"}
        </span>
        <input
          type="range"
          min={0}
          max={s.time_h.length - 1}
          value={i}
          onChange={(e) => setI(Number(e.target.value))}
          aria-label="Remediation time"
        />
      </label>
      <p className="legend-row muted">
        scale: pressure up to {pMax.toFixed(1)} m · |flow| up to {fMax.toFixed(1)} L/s · dark pipe = closed by
        the intervention ({s.closed.map(refLabel).join(", ") || "none"})
      </p>
      <Lines
        t={s.time_h}
        a={s.leak}
        b={none?.series?.leak ?? null}
        unit="L/s"
        title="Leak outflow (Core leak model)"
      />
      <Lines t={s.time_h} a={s.tank_m3} b={none?.series?.tank_m3 ?? null} unit="m³" title="Tank 2 volume" />
      <Lines
        t={s.time_h}
        a={s.pressure.get(focus)!}
        b={none?.series?.pressure.get(focus) ?? null}
        unit={network.units.pressure}
        title={`Pressure at ${refLabel(focus)} (select a junction to change)`}
      />
      <p className="legend-row">
        <span>
          <i className="sw line-with" /> with intervention
        </span>
        <span>
          <i className="sw line-without" /> without (no action)
        </span>
      </p>
      {s.derived.length > 0 && (
        <details>
          <summary>Derived leak links ({s.derived.length})</summary>
          <p className="foot">
            Core models a leak by splitting the pipe and adding a link (
            <code>{s.derived.map((d) => d.id).join(", ")}</code>). These are part of Core's leak model, not
            network pipes, and are not drawn.
          </p>
          <table className="outcomes">
            <tbody>
              {s.derived.map((d) => (
                <tr key={d.id}>
                  <td>
                    <code>{d.id}</code> (derived, on {refLabel(d.of)})
                  </td>
                  <td className="num">{d.v[i]!.toFixed(3)} L/s at the selected time</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </section>
  );
}
