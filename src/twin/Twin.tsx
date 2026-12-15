import { useEffect, useMemo, useState } from "react";
import type { ComponentRef, Network, OperatorIncident } from "../domain/types";
import { IntroduceLeak } from "../lab/IntroduceLeak";
import { useLive } from "../live/LiveContext";
import { LivePanel } from "../live/LivePanel";
import { mainHealth } from "../live/mainClient";
import { NetworkScene } from "../scene/NetworkScene";
import { magnitudeColor, residualColor } from "../scene/palette";
import type { SceneView } from "../scene/pipes";
import { useReference } from "../scenario/reference";
import type { RemRun } from "../scenario/remediation";
import { useScenario } from "../scenario/ScenarioContext";
import { maxAbs, type SimState } from "../scenario/sim";
import { DisplaySettings, useSettings } from "../settings/Settings";
import { ROUTES } from "../shell/route";
import { BUILD, shortCommit } from "../buildInfo";
import { clock } from "../ui/format";
import { TwinInspector } from "./TwinInspector";

const NO_TINT = new Map<ComponentRef, string>();
const VIEWS: [SceneView, string, string][] = [
  [
    "infrastructure",
    "Infrastructure",
    "The physical network: pipes in open trenches, chambers, pump station, tank tower",
  ],
  ["underground", "Underground", "Ground made see-through: the buried network and the soil section"],
  ["xray", "X-ray", "Pipe walls nearly clear: the water inside is the subject"],
  ["schematic", "Schematic", "Plan view of the topology only"],
];
/** playback speeds: samples per second (one sample = Main's 30 min step) */
const SPEEDS = [
  [2, "1 h/s"],
  [4, "2 h/s"],
  [8, "4 h/s"],
  [16, "8 h/s"],
] as const;

type Observed = Pick<OperatorIncident, "observed" | "nominal">;
type Truth = {
  location: ComponentRef | null;
  start_s: number | null;
  family: string;
  eventClass: string;
} | null;

/** The home experience: the 3D network fills the screen; everything else is small and on demand. */
export function Twin() {
  const { active, showTruth } = useScenario();
  // a new library scenario (or showing its fault) starts the view afresh. Live sessions and their reveal keep the same
  // 3D canvas (no WebGL context churn, no shader recompilation); TwinView resets only its view state for them.
  const k = active ? `${active.sha256}-${showTruth}` : "normal";
  return <TwinView key={k} />;
}

function TwinView() {
  const ref = useReference();
  const network: Network = ref.network;
  const { active, showTruth, setShowTruth, sim, manifest, clear } = useScenario();
  const live = useLive();
  const { motion } = useSettings();
  const liveOn = live.phase !== "idle";

  // ---- one view model for the three modes: home (Main's nominal model), library scenario, live session
  const baseline: SimState | null = liveOn
    ? (live.observation?.nominalState ?? ref.nominal)
    : active
      ? sim.nominal
      : ref.nominal;
  const observedSrc: Observed | null = liveOn ? live.observation : (active?.incident ?? null);
  const truth: Truth = liveOn
    ? (live.reveal?.revealed.truth ?? null)
    : active && showTruth
      ? active.truth.truth
      : null;
  const trueState: SimState | null = liveOn ? (live.reveal?.truthState ?? null) : truth ? sim.scenario : null;
  const leakTruth =
    truth && truth.family === "leak" && truth.location && truth.start_s !== null ? truth : null;

  // the record (0–72 h, scenario) and, once Main has simulated the decision, the 24 h after it (48–96 h model)
  const [period, setPeriod] = useState<"record" | "after">("record");
  const outcome = liveOn ? live.outcome : null;
  const afterRun: RemRun | null = period === "after" && outcome ? outcome.run : null;
  const [afterWhich, setAfterWhich] = useState<"with" | "without">("with");
  const afterShown = afterRun ? (afterWhich === "with" ? afterRun : (outcome?.none ?? null)) : null;

  const recordTime = (trueState ?? baseline)?.time_s ?? live.observation?.time_s ?? [0];
  const time_s = afterRun?.series ? afterRun.series.time_h.map((h) => Math.round(h * 3600)) : recordTime;
  const onset = leakTruth && !afterRun ? time_s.findIndex((x) => x >= leakTruth.start_s!) : -1;
  const decisionIdx = afterRun ? time_s.findIndex((t) => t >= 72 * 3600) : -1;
  const [selected, setSelected] = useState<ComponentRef | null>(leakTruth ? leakTruth.location : null);
  const [hovered, setHovered] = useState<ComponentRef | null>(null);
  const [view, setView] = useState<SceneView>("infrastructure");
  const [timeIndex, setTimeIndex] = useState(onset > 0 ? Math.max(0, onset - 4) : 0);
  const [playing, setPlaying] = useState(onset > 0 && motion);
  const [speed, setSpeed] = useState(4);
  const [water, setWater] = useState<"fault" | "baseline">("fault");
  const [pressure, setPressure] = useState(false);
  const [labels, setLabels] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [reset, setReset] = useState(0);
  const [leakFor, setLeakFor] = useState<ComponentRef | null>(null);
  const [core, setCore] = useState<"checking" | "live" | "off">("checking");
  const [explorer, setExplorer] = useState(false);
  // a new live session, or its reveal, starts the view afresh (adjusted during render, React's pattern for state that
  // follows a changed input; the canvas is kept)
  const liveKey = `${live.handle?.id ?? ""}|${live.reveal ? 1 : 0}`;
  const [seenLive, setSeenLive] = useState(liveKey);
  if (seenLive !== liveKey) {
    setSeenLive(liveKey);
    setPeriod("record");
    setSelected(leakTruth ? leakTruth.location : null);
    const on = leakTruth ? recordTime.findIndex((x) => x >= leakTruth.start_s!) : -1;
    setTimeIndex(on > 0 ? Math.max(0, on - 4) : 0);
    setPlaying(on > 0 && motion);
    setWater("fault");
    setExplorer(false); // the incident panel takes the left column
  }
  const last = time_s.length - 1;
  const ti = Math.min(timeIndex, last);

  useEffect(() => {
    void mainHealth().then((h) => setCore(h ? "live" : "off"));
  }, []);
  // playback stops by itself at the last sample
  const running = playing && ti < last;
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setTimeIndex((k) => Math.min(last, k + 1)), 1000 / speed);
    return () => clearInterval(id);
  }, [running, speed, last]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, select, textarea, [role=dialog]")) return;
      if (e.key === "h" || e.key === "H") setHidden((x) => !x);
      else if (e.key === "Escape") setSelected(null);
      else if (e.key === " ") {
        e.preventDefault();
        setPlaying((x) => !x);
      }
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, []);

  // water and pressures shown: the decision's outcome run, the revealed true network, or Main's normal-network model
  const recordState = water === "fault" && trueState ? trueState : baseline;
  const flow = useMemo(() => {
    if (afterShown?.series)
      return new Map([...afterShown.series.flow].map(([r, v]) => [r, v[ti] ?? null] as const));
    return recordState ? new Map([...recordState.flow].map(([r, v]) => [r, v[ti] ?? null])) : undefined;
  }, [afterShown, recordState, ti]);
  const flowScale =
    Math.max(
      baseline ? maxAbs(baseline) : 0,
      trueState ? maxAbs(trueState) : 0,
      ...(afterShown?.series ? [...afterShown.series.flow.values()].flatMap((v) => v.map(Math.abs)) : [0]),
    ) || 1;
  const leakSeries = afterShown?.series
    ? afterShown.series.leak
    : recordState === trueState
      ? trueState?.leakFlow
      : null;
  const leakMax = leakSeries ? Math.max(0, ...leakSeries) : 0;
  const leakNow = leakSeries?.[ti] ?? 0;
  const leaks =
    leakTruth &&
    (afterShown || recordState === trueState) &&
    (afterShown ? leakNow > 0.05 : time_s[ti]! >= leakTruth.start_s!)
      ? [{ ref: leakTruth.location!, intensity: leakMax > 0 ? Math.max(0.15, leakNow / leakMax) : 0.5 }]
      : [];
  const closed = useMemo(
    () => (afterShown?.series && afterWhich === "with" ? new Set(afterShown.series.closed) : undefined),
    [afterShown, afterWhich],
  );

  // sensor housings: observed − Main's nominal model (operator-visible data only), during the 72 h record
  const sensorTint = useMemo(() => {
    if (!observedSrc || afterRun) return NO_TINT;
    const m = new Map<ComponentRef, string>();
    const res = (o: (number | null)[], n: (number | null)[] | undefined) =>
      o[ti] == null || n?.[ti] == null ? null : o[ti]! - n[ti]!;
    for (const [r, s] of observedSrc.observed.pressure)
      m.set(r, residualColor(res(s.v, observedSrc.nominal.pressure.get(r)?.v), 6));
    for (const [r, s] of observedSrc.observed.flow)
      m.set(r, residualColor(res(s.v, observedSrc.nominal.flow.get(r)?.v), 3));
    return m;
  }, [observedSrc, ti, afterRun]);
  const pressureMap = afterShown?.series?.pressure ?? recordState?.pressure;
  const { nodeColor, pRange } = useMemo(() => {
    if (!pressure || !pressureMap) return { nodeColor: undefined, pRange: null };
    const all = [...pressureMap.values()].flat();
    const lo = Math.min(...all),
      hi = Math.max(...all);
    const m = new Map<ComponentRef, string>();
    for (const [r, v] of pressureMap) m.set(r, magnitudeColor((v[ti]! - lo) / (hi - lo || 1)));
    return { nodeColor: m, pRange: [lo, hi] as const };
  }, [pressure, pressureMap, ti]);

  const leakPipes = manifest?.capabilities.valid_locations.abrupt_leak ?? null;
  const livePhaseText: Record<string, string> = {
    starting: "Starting a run on AquaScope Main…",
    simulating: "Main is simulating 72 h…",
    observed: "Sensors recorded 72 h · investigate to get Main's diagnosis",
    investigating: "Main is investigating…",
    decision_ready: "Main's decision is ready",
    confirming: "Main is re-planning…",
    deciding: "Recording the decision…",
    executing: "Main is simulating the decided action…",
    verified: "Outcome simulated by Main",
    failed: "The live run stopped (see the panel)",
  };
  const status = liveOn
    ? `${livePhaseText[live.phase] ?? live.phase}${live.reveal ? " · truth revealed" : " · fault hidden from the operator"}`
    : !active
      ? baseline
        ? "Normal operation · Main's model"
        : (ref.error ?? "Loading Main's model…")
      : leakTruth
        ? `Leak on pipe ${leakTruth.location!.slice(5)} · Main pre-generated run`
        : truth
          ? `${truth.family} fault shown · Main simulation`
          : "Scenario active · injected fault hidden";
  const leakNote =
    leakTruth && !afterRun
      ? time_s[ti]! >= leakTruth.start_s!
        ? `leaking since ${clock(leakTruth.start_s!)}`
        : `leak starts ${clock(leakTruth.start_s!)}`
      : afterRun
        ? ti >= decisionIdx
          ? `${afterWhich === "with" ? "after the decided action" : "if nothing had been done"}`
          : "before the decision (72 h)"
        : null;
  const groups: [string, { ref: ComponentRef; label: string }[]][] = [
    [
      "Pipes",
      network.links.filter((l) => l.type === "pipe").map((l) => ({ ref: l.ref, label: `Pipe ${l.id}` })),
    ],
    [
      "Pumps",
      network.links.filter((l) => l.type === "pump").map((l) => ({ ref: l.ref, label: `Pump ${l.id}` })),
    ],
    [
      "Junctions",
      network.nodes
        .filter((n) => n.type === "junction")
        .map((n) => ({ ref: n.ref, label: `Junction ${n.id}` })),
    ],
    [
      "Storage",
      network.nodes
        .filter((n) => n.type !== "junction")
        .map((n) => ({ ref: n.ref, label: `${n.type === "tank" ? "Tank" : "Reservoir"} ${n.id}` })),
    ],
    [
      "Sensors",
      [
        ...network.nodes
          .filter((n) => n.pressureSensor)
          .map((n) => ({ ref: n.ref, label: `Pressure · junction ${n.id}` })),
        ...network.links
          .filter((l) => l.flowSensor)
          .map((l) => ({ ref: l.ref, label: `Flow · ${l.type} ${l.id}` })),
      ],
    ],
  ];
  const waterText = afterShown
    ? `Water: Main's 96 h simulation ${afterWhich === "with" ? "with the decided action" : "without any action"} (simulated, not measured).`
    : recordState
      ? recordState === trueState
        ? liveOn
          ? "Water: Main's simulation of the true network, revealed after the decision (simulated, not measured)."
          : "Water: Main's simulation with the fault, every pipe (simulated, not measured)."
        : "Water: Main's model of the NORMAL network, every pipe (expected, not measured). Sensor colours show what the instruments recorded."
      : "Water drawn still: no flow data from Main.";

  return (
    <main className={`twin ${hidden ? "ui-hidden" : ""}`} aria-label="3D water network">
      <div className="twin-canvas" data-testid="twin-canvas">
        <NetworkScene
          network={network}
          selected={selected}
          hovered={hovered}
          onSelect={setSelected}
          onHover={setHovered}
          sensorTint={sensorTint}
          markers={[]}
          showLabels={labels}
          resetToken={reset}
          intro
          view={view}
          leaks={leaks}
          {...(flow ? { flow, flowScale } : {})}
          {...(nodeColor ? { nodeColor } : {})}
          {...(closed ? { closed } : {})}
        />
      </div>

      {hidden ? (
        <button type="button" className="twin-show" onClick={() => setHidden(false)} data-testid="show-ui">
          Show interface (H)
        </button>
      ) : (
        <>
          <header className="twin-top">
            <span className="twin-brand">AquaScope 3D</span>
            <select aria-label="Network" title="AquaScope Main provides one network" defaultValue="net1">
              <option value="net1">EPANET Net1 · AquaScope Main</option>
            </select>
            <span
              className={`twin-status ${leaks.length ? "alert" : ""}`}
              data-testid="twin-status"
              role="status"
            >
              {status}
              {leakNote && <small> · {leakNote}</small>}
              {!liveOn && active && !showTruth && (
                <button type="button" className="inline" onClick={() => setShowTruth(true)}>
                  Show the injected fault
                </button>
              )}
              {!liveOn && active && (
                <button type="button" className="inline" onClick={clear} title="Back to the normal network">
                  Clear
                </button>
              )}
              <small
                className={`core ${core}`}
                title="AquaScope Main, used by Introduce leak and the live journey"
              >
                {core === "live" ? "Main live" : core === "off" ? "Main: not running" : "…"}
              </small>
            </span>
            <div className="seg-ctl twin-views" role="group" aria-label="View">
              {VIEWS.map(([k, text, title]) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={view === k}
                  title={title}
                  onClick={() => setView(k)}
                >
                  {text}
                </button>
              ))}
            </div>
            <DisplaySettings>
              <fieldset>
                <legend>Scene</legend>
                <label>
                  <input type="checkbox" checked={labels} onChange={(e) => setLabels(e.target.checked)} />{" "}
                  Name every component
                </label>
                <label>
                  <input type="checkbox" checked={pressure} onChange={(e) => setPressure(e.target.checked)} />{" "}
                  Colour junctions by pressure
                </label>
              </fieldset>
            </DisplaySettings>
            <details className="twin-menu">
              <summary>Analysis</summary>
              <nav aria-label="Analysis">
                {ROUTES.filter((r) => r.id !== "twin").map((r) => (
                  <a key={r.id} href={`#/${r.id}`}>
                    {r.label}
                  </a>
                ))}
              </nav>
            </details>
            <button
              type="button"
              onClick={() => setHidden(true)}
              title="Hide every panel (H)"
              data-testid="hide-ui"
            >
              Hide UI
            </button>
          </header>

          <details
            className="twin-explorer"
            open={explorer}
            onToggle={(e) => setExplorer((e.currentTarget as HTMLDetailsElement).open)}
          >
            <summary>Components</summary>
            {groups.map(([g, items]) => (
              <section key={g}>
                <h3>{g}</h3>
                <ul>
                  {items.map((x) => (
                    <li key={`${g}-${x.ref}`}>
                      <button
                        type="button"
                        aria-current={selected === x.ref ? "true" : undefined}
                        onClick={() => setSelected(x.ref)}
                        onMouseEnter={() => setHovered(x.ref)}
                        onMouseLeave={() => setHovered(null)}
                      >
                        {x.label}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </details>

          {liveOn && (
            <LivePanel
              period={period}
              onReplay={() => {
                setPeriod("record");
                setTimeIndex(0);
                setPlaying(motion);
              }}
              onShowAfter={() => {
                setPeriod("after");
                setTimeIndex(0);
                setPlaying(motion);
              }}
            />
          )}

          {selected && (
            <TwinInspector
              network={network}
              selected={selected}
              onSelect={setSelected}
              timeIndex={ti}
              baseline={afterRun ? null : baseline}
              fault={!afterRun && recordState === trueState ? trueState : null}
              observed={afterRun ? null : (observedSrc?.observed ?? null)}
              after={afterShown}
              leakPipes={leakPipes}
              onIntroduceLeak={setLeakFor}
            />
          )}

          <footer className="twin-strip" aria-label="Simulation time">
            <button
              type="button"
              className="play"
              onClick={() => {
                if (ti >= last) setTimeIndex(0);
                setPlaying(!running);
              }}
              aria-label={running ? "Pause" : "Play"}
              data-testid="twin-play"
            >
              {running ? "❚❚" : "▶"}
            </button>
            <div className="track">
              <input
                type="range"
                min={0}
                max={last}
                value={ti}
                onChange={(e) => setTimeIndex(Number(e.target.value))}
                aria-label="Simulation time"
                aria-valuetext={clock(time_s[ti] ?? 0)}
                data-testid="twin-time"
              />
              {onset > 0 && (
                <i
                  className="onset"
                  style={{ left: `${(onset / last) * 100}%` }}
                  title={`Leak onset ${clock(time_s[onset]!)}`}
                />
              )}
              {decisionIdx > 0 && (
                <i
                  className="onset decision"
                  style={{ left: `${(decisionIdx / last) * 100}%` }}
                  title="Decision (72 h)"
                />
              )}
            </div>
            <span className="clock" data-testid="twin-clock" data-sample={ti + 1}>
              {clock(time_s[ti] ?? 0)}
            </span>
            <select
              aria-label="Simulation speed"
              value={speed}
              onChange={(e) => setSpeed(Number(e.target.value))}
            >
              {SPEEDS.map(([v, t]) => (
                <option key={v} value={v}>
                  {t}
                </option>
              ))}
            </select>
            {trueState && !afterRun && (
              <div className="seg-ctl" role="group" aria-label="Water">
                <button type="button" aria-pressed={water === "fault"} onClick={() => setWater("fault")}>
                  {liveOn ? "True network" : "With leak"}
                </button>
                <button
                  type="button"
                  aria-pressed={water === "baseline"}
                  onClick={() => setWater("baseline")}
                >
                  Normal
                </button>
              </div>
            )}
            {afterRun && (
              <div className="seg-ctl" role="group" aria-label="After the decision">
                <button
                  type="button"
                  aria-pressed={afterWhich === "with"}
                  onClick={() => setAfterWhich("with")}
                >
                  With the action
                </button>
                <button
                  type="button"
                  aria-pressed={afterWhich === "without"}
                  disabled={!outcome?.none}
                  onClick={() => setAfterWhich("without")}
                >
                  No action
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={() => {
                setPlaying(false);
                setTimeIndex(onset > 0 ? Math.max(0, onset - 4) : 0);
                setReset((x) => x + 1);
              }}
              title="Back to the start and the home view"
            >
              Reset view
            </button>
          </footer>
          <p className="twin-note" data-testid="water-source">
            {waterText} Layout schematic; surroundings illustrative, not a real place.
            {pRange && ` Junction pressure ${pRange[0].toFixed(0)}–${pRange[1].toFixed(0)} m.`}
            <span className={BUILD.dirty ? "build dirty" : "build"}>
              {" "}
              build {shortCommit(BUILD.commit)}
              {BUILD.dirty ? " · DIRTY BUILD" : ""}
            </span>
          </p>
        </>
      )}
      {leakFor && (
        <IntroduceLeak pipe={leakFor} time_s={time_s[ti] ?? null} onClose={() => setLeakFor(null)} />
      )}
    </main>
  );
}
