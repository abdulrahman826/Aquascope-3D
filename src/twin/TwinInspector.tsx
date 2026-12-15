import type { ComponentRef, Network, OperatorIncident } from "../domain/types";
import type { RemRun } from "../scenario/remediation";
import type { SimState } from "../scenario/sim";
import { clock } from "../ui/format";

type Props = {
  network: Network;
  selected: ComponentRef;
  onSelect: (r: ComponentRef | null) => void;
  timeIndex: number;
  /** Main's normal-network model; Main's simulation of the shown (revealed) fault network, null when not shown */
  baseline: SimState | null;
  fault: SimState | null;
  /** after a decision: Main's 96 h simulation of the shown branch (with / without the action), 48–96 h */
  after?: RemRun | null;
  /** what the instruments recorded (operator-visible), when a scenario or live session has readings */
  observed: OperatorIncident["observed"] | null;
  leakPipes: string[] | null;
  onIntroduceLeak: (r: ComponentRef) => void;
};

const name = (net: Network, r: ComponentRef) => {
  const n = net.nodes.find((x) => x.ref === r);
  if (n) return `${n.type[0]!.toUpperCase()}${n.type.slice(1)} ${n.id}`;
  const l = net.links.find((x) => x.ref === r);
  return l ? `${l.type === "pump" ? "Pump" : "Pipe"} ${l.id}` : r;
};

/** Small history plot: one or two series over Core's time axis, with the shown sample marked. Values are drawn as
 * given; gaps (null) break the line. */
function Spark({
  a,
  b,
  i,
  unit,
  labels,
}: {
  a: (number | null)[];
  b?: (number | null)[] | undefined;
  i: number;
  unit: string;
  labels: [string, string?];
}) {
  const W = 260,
    H = 54;
  const all = [...a, ...(b ?? [])].filter((x): x is number => x !== null && Number.isFinite(x));
  if (all.length === 0) return null;
  let lo = Math.min(...all),
    hi = Math.max(...all);
  if (hi - lo < 1e-6) [lo, hi] = [lo - 1, hi + 1];
  const x = (k: number) => (k / Math.max(1, a.length - 1)) * W;
  const y = (v: number) => H - 4 - ((v - lo) / (hi - lo)) * (H - 8);
  const path = (s: (number | null)[]) =>
    s
      .map((v, k) =>
        v === null ? "" : `${k === 0 || s[k - 1] === null ? "M" : "L"}${x(k).toFixed(1)},${y(v).toFixed(1)}`,
      )
      .join("");
  return (
    <figure className="spark">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${labels[0]} history, ${unit}`}>
        {b && <path d={path(b)} className="spark-b" />}
        <path d={path(a)} className="spark-a" />
        <line x1={x(i)} x2={x(i)} y1={0} y2={H} className="spark-t" />
      </svg>
      <figcaption>
        <span className="spark-key a">{labels[0]}</span>
        {b && labels[1] && <span className="spark-key b">{labels[1]}</span>}
        <span>
          {lo.toFixed(1)}–{hi.toFixed(1)} {unit} · {(a.length - 1) / 2} h
        </span>
      </figcaption>
    </figure>
  );
}

const Row = ({ k, v, testid }: { k: string; v: React.ReactNode; testid?: string }) => (
  <div className="kv" data-testid={testid}>
    <span>{k}</span>
    <b>{v}</b>
  </div>
);

/** Contextual inspection of one component: only what Main provides for it, each value labelled by where it comes
 * from (network data, Main's simulation or model, sensor reading). Missing values are said to be missing, never 0. */
export function TwinInspector(p: Props) {
  const { network: net, selected: r, timeIndex: i } = p;
  const node = net.nodes.find((x) => x.ref === r);
  const link = net.links.find((x) => x.ref === r);
  const afterSim = p.after?.series
    ? {
        time_s: p.after.series.time_h.map((h) => Math.round(h * 3600)),
        flow: p.after.series.flow,
        pressure: p.after.series.pressure,
      }
    : null;
  const sim = afterSim ?? p.fault ?? p.baseline;
  const simText = afterSim
    ? "Main's simulation after the decision"
    : p.fault
      ? p.fault.kind === "simulator_truth"
        ? "Main's simulation of the true network"
        : "Main's simulation"
      : "Main's model of the normal network (expected)";
  const t = sim?.time_s[i];
  const dir = (q: number, l: NonNullable<typeof link>) =>
    Math.abs(q) < 0.05 ? "still" : `towards ${name(net, q > 0 ? l.to : l.from).toLowerCase()}`;

  let body: React.ReactNode = null;
  if (link) {
    const q = sim?.flow.get(r)?.[i];
    const q0 = p.fault ? p.baseline?.flow.get(r)?.[i] : undefined;
    const meter = link.flowSensor ? p.observed?.flow.get(r) : undefined;
    const leakOk = link.type === "pipe" && p.leakPipes?.includes(link.id);
    body = (
      <>
        <Row
          k="Connects"
          v={
            <>
              <button type="button" className="linklike" onClick={() => p.onSelect(link.from)}>
                {name(net, link.from)}
              </button>{" "}
              →{" "}
              <button type="button" className="linklike" onClick={() => p.onSelect(link.to)}>
                {name(net, link.to)}
              </button>
            </>
          }
        />
        {link.type === "pipe" && (
          <>
            <Row
              k="Diameter"
              v={link.diameter_mm === null ? "not in Main's data" : `${link.diameter_mm} mm`}
            />
            <Row k="Length" v={`${link.length_m.toFixed(0)} m`} />
          </>
        )}
        {link.type === "pump" && <Row k="Head, speed, power" v="not in Main's data" />}
        <h3>Flow · {simText}</h3>
        {q === undefined || q === null ? (
          <p className="muted">Main gives no flow for this {link.type} here.</p>
        ) : (
          <>
            <Row
              testid="inspect-flow"
              k={t !== undefined ? clock(t) : "Now"}
              v={`${Math.abs(q).toFixed(2)} L/s ${dir(q, link)}`}
            />
            {q0 !== undefined && q0 !== null && (
              <Row
                k="Normal network"
                v={`${Math.abs(q0).toFixed(2)} L/s (${q - q0 >= 0 ? "+" : "−"}${Math.abs(q - q0).toFixed(2)})`}
              />
            )}
            <Spark
              a={sim!.flow.get(r)!}
              b={p.fault ? p.baseline?.flow.get(r) : undefined}
              i={i}
              unit="L/s"
              labels={[afterSim ? "after decision" : p.fault ? "true network" : "normal", "normal"]}
            />
          </>
        )}
        <h3>Flow meter</h3>
        {!link.flowSensor ? (
          <p className="muted">No meter on this {link.type}: nothing here is measured.</p>
        ) : meter ? (
          <>
            <Row
              testid="inspect-meter"
              k="Reading"
              v={meter.v[i] == null ? "no reading" : `${meter.v[i]!.toFixed(2)} L/s`}
            />
            <Spark a={meter.v} i={i} unit="L/s" labels={["sensor reading"]} />
          </>
        ) : (
          <p className="muted">
            {afterSim
              ? "The 24 h after the decision are a simulation; the meter's readings cover the 72 h record."
              : "Readings exist only in a Main scenario. Introduce a leak to generate one."}
          </p>
        )}
        {link.type === "pipe" &&
          (leakOk ? (
            <button
              type="button"
              className="primary wide"
              data-testid="introduce-leak-open"
              onClick={() => p.onIntroduceLeak(r)}
            >
              Introduce leak…
            </button>
          ) : (
            p.leakPipes && (
              <p className="muted">Main does not simulate leaks on this pipe (the tank riser).</p>
            )
          ))}
      </>
    );
  } else if (node) {
    const conn = net.links.filter((l) => l.from === r || l.to === r);
    const pr = node.type === "junction" ? sim?.pressure.get(r) : undefined;
    const pr0 = p.fault ? p.baseline?.pressure.get(r) : undefined;
    const gauge = node.pressureSensor ? p.observed?.pressure.get(r) : undefined;
    const riser = node.type === "tank" ? conn[0] : undefined;
    const qr = riser ? sim?.flow.get(riser.ref)?.[i] : undefined;
    body = (
      <>
        <Row k="Elevation" v={`${node.elevation_m.toFixed(1)} m`} />
        <Row
          k="Connected"
          v={conn.map((l, k) => (
            <span key={l.ref}>
              {k > 0 && ", "}
              <button type="button" className="linklike" onClick={() => p.onSelect(l.ref)}>
                {l.type === "pump" ? "pump" : "pipe"} {l.id}
              </button>
            </span>
          ))}
        />
        {node.type === "reservoir" && (
          <p className="muted">Fixed-head source: the elevation is its water level.</p>
        )}
        {node.type === "tank" && (
          <>
            <Row k="Water level" v="not in Main's export" />
            {riser && qr !== undefined && qr !== null && (
              <Row
                k={`Riser (${simText.toLowerCase()})`}
                v={
                  Math.abs(qr) < 0.05
                    ? "no flow"
                    : `${Math.abs(qr).toFixed(1)} L/s, ${(riser.from === r) === qr > 0 ? "draining" : "filling"}`
                }
              />
            )}
          </>
        )}
        {pr && (
          <>
            <h3>Pressure · {simText}</h3>
            <Row
              testid="inspect-pressure"
              k={t !== undefined ? clock(t) : "Now"}
              v={`${pr[i]!.toFixed(2)} m`}
            />
            {pr0 && (
              <Row
                k="Normal network"
                v={`${pr0[i]!.toFixed(2)} m (${pr[i]! - pr0[i]! >= 0 ? "+" : "−"}${Math.abs(pr[i]! - pr0[i]!).toFixed(2)})`}
              />
            )}
            <Spark
              a={pr}
              b={pr0}
              i={i}
              unit="m"
              labels={[afterSim ? "after decision" : p.fault ? "true network" : "normal", "normal"]}
            />
          </>
        )}
        {node.pressureSensor && (
          <>
            <h3>Pressure sensor</h3>
            {gauge ? (
              <>
                <Row
                  testid="inspect-gauge"
                  k="Reading"
                  v={gauge.v[i] == null ? "no reading" : `${gauge.v[i]!.toFixed(2)} m`}
                />
                <Spark a={gauge.v} i={i} unit="m" labels={["sensor reading"]} />
              </>
            ) : (
              <p className="muted">
                {afterSim
                  ? "The 24 h after the decision are a simulation; the sensor's readings cover the 72 h record."
                  : "Readings exist only in a Main scenario. Introduce a leak to generate one."}
              </p>
            )}
          </>
        )}
      </>
    );
  }
  return (
    <aside className="twin-inspect" aria-label="Component" data-testid="twin-inspector">
      <header>
        <h2>{name(net, r)}</h2>
        <button type="button" className="icon" aria-label="Close" onClick={() => p.onSelect(null)}>
          ×
        </button>
      </header>
      {body}
      <p className="fine">
        Network data and simulations: AquaScope Main. Simulated values are not sensor readings.
      </p>
    </aside>
  );
}
