import { useEffect, useMemo, useState } from "react";
import type { ComponentRef, Network } from "../domain/types";
import { IntroduceLeak } from "../lab/IntroduceLeak";
import { NetworkScene } from "../scene/NetworkScene";
import { magnitudeColor, residualColor } from "../scene/palette";
import type { SceneView } from "../scene/pipes";
import { liveHealth } from "../scenario/liveClient";
import { useScenario } from "../scenario/ScenarioContext";
import { maxAbs, type SimState } from "../scenario/sim";
import { useNominal } from "../scenario/useNominal";
import { DisplaySettings, useSettings } from "../settings/Settings";
import { ROUTES } from "../shell/route";
import { BUILD, shortCommit } from "../buildInfo";
import { clock } from "../ui/format";
import { takeTwinSelection } from "../inspect/pending";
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
/** playback speeds: samples per second (one sample = Core's 30 min step) */
const SPEEDS = [
  [2, "1 h/s"],
  [4, "2 h/s"],
  [8, "4 h/s"],
  [16, "8 h/s"],
] as const;

/** The home experience: the 3D network fills the screen; everything else is small and on demand. */
export function Twin({ network }: { network: Network }) {
  const { active, showTruth } = useScenario();
  // a new scenario (or showing its fault) starts the view afresh: selection, time and playback
  return <TwinView key={active ? `${active.sha256}-${showTruth}` : "normal"} network={network} />;
}

function TwinView({ network }: { network: Network }) {
  const { active, showTruth, setShowTruth, sim, manifest, execution, clear } = useScenario();
  const { motion } = useSettings();
  const own = useNominal(network, active !== null);
  const baseline: SimState | null = active ? sim.nominal : own.sim;
  const tr = active && showTruth ? active.truth.truth : null;
  const fault: SimState | null = tr ? sim.scenario : null;
  const leak = tr && tr.family === "leak" && tr.location && tr.start_s !== null ? tr : null;

  const time_s = (fault ?? baseline)?.time_s ?? active?.incident.time_s ?? [0];
  const onset = leak ? time_s.findIndex((x) => x >= leak.start_s!) : -1;
  const [selected, setSelected] = useState<ComponentRef | null>(
    () => takeTwinSelection() ?? (leak ? leak.location : null),
  );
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
  const last = time_s.length - 1;

  useEffect(() => {
    void liveHealth().then((h) => setCore(h ? "live" : "off"));
  }, []);
  // playback stops by itself at the last sample
  const running = playing && timeIndex < last;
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

  const state = water === "fault" && fault ? fault : baseline;
  const flow = useMemo(
    () => (state ? new Map([...state.flow].map(([r, v]) => [r, v[timeIndex] ?? null])) : undefined),
    [state, timeIndex],
  );
  const flowScale = Math.max(baseline ? maxAbs(baseline) : 0, fault ? maxAbs(fault) : 0) || 1;
  const leaks =
    leak && state === fault && time_s[timeIndex]! >= leak.start_s!
      ? [{ ref: leak.location!, intensity: leak.severity }]
      : [];

  // sensor housings: observed − Core model, only when a scenario's readings exist
  const sensorTint = useMemo(() => {
    if (!active) return NO_TINT;
    const inc = active.incident;
    const m = new Map<ComponentRef, string>();
    const res = (o: (number | null)[], n: (number | null)[] | undefined) =>
      o[timeIndex] == null || n?.[timeIndex] == null ? null : o[timeIndex]! - n[timeIndex]!;
    for (const [ref, s] of inc.observed.pressure)
      m.set(ref, residualColor(res(s.v, inc.nominal.pressure.get(ref)?.v), 6));
    for (const [ref, s] of inc.observed.flow)
      m.set(ref, residualColor(res(s.v, inc.nominal.flow.get(ref)?.v), 3));
    return m;
  }, [active, timeIndex]);
  const { nodeColor, pRange } = useMemo(() => {
    if (!pressure || !state) return { nodeColor: undefined, pRange: null };
    const all = [...state.pressure.values()].flat();
    const lo = Math.min(...all),
      hi = Math.max(...all);
    const m = new Map<ComponentRef, string>();
    for (const [ref, v] of state.pressure) m.set(ref, magnitudeColor((v[timeIndex]! - lo) / (hi - lo || 1)));
    return { nodeColor: m, pRange: [lo, hi] as const };
  }, [pressure, state, timeIndex]);

  const leakPipes = manifest?.capabilities.valid_locations.abrupt_leak ?? null;
  const status = !active
    ? baseline
      ? "Normal operation · Core model"
      : (own.error ?? "Loading Core's model…")
    : leak
      ? `Leak on pipe ${leak.location!.slice(5)} · ${execution?.kind === "live" ? "Core live run" : "Core pre-generated run"}`
      : tr
        ? `${tr.family} fault shown · Core simulation`
        : "Scenario active · injected fault hidden";
  const leakNote = leak
    ? time_s[timeIndex]! >= leak.start_s!
      ? `leaking since ${clock(leak.start_s!)}`
      : `leak starts ${clock(leak.start_s!)}`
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
            <select aria-label="Network" title="AquaScope Core provides one network" defaultValue="net1">
              <option value="net1">EPANET Net1 · AquaScope Core</option>
            </select>
            <span className={`twin-status ${leak ? "alert" : ""}`} data-testid="twin-status" role="status">
              {status}
              {leakNote && <small> · {leakNote}</small>}
              {active && !showTruth && (
                <button type="button" className="inline" onClick={() => setShowTruth(true)}>
                  Show the injected fault
                </button>
              )}
              {active && (
                <button type="button" className="inline" onClick={clear} title="Back to the normal network">
                  Clear
                </button>
              )}
              <small className={`core ${core}`} title="Local AquaScope Core runner, used by Introduce leak">
                {core === "live" ? "Core live" : core === "off" ? "Core live: not running" : "…"}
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

          <details className="twin-explorer">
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

          {selected && (
            <TwinInspector
              network={network}
              selected={selected}
              onSelect={setSelected}
              timeIndex={timeIndex}
              baseline={baseline}
              fault={state === fault ? fault : null}
              incident={active?.incident ?? null}
              leakPipes={leakPipes}
              onIntroduceLeak={setLeakFor}
            />
          )}

          <footer className="twin-strip" aria-label="Simulation time">
            <button
              type="button"
              className="play"
              onClick={() => {
                if (timeIndex >= last) setTimeIndex(0);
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
                value={timeIndex}
                onChange={(e) => setTimeIndex(Number(e.target.value))}
                aria-label="Simulation time"
                aria-valuetext={clock(time_s[timeIndex] ?? 0)}
                data-testid="twin-time"
              />
              {onset > 0 && (
                <i
                  className="onset"
                  style={{ left: `${(onset / last) * 100}%` }}
                  title={`Leak onset ${clock(time_s[onset]!)}`}
                />
              )}
            </div>
            <span className="clock" data-testid="twin-clock" data-sample={timeIndex + 1}>
              {clock(time_s[timeIndex] ?? 0)}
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
            {fault && (
              <div className="seg-ctl" role="group" aria-label="Water">
                <button type="button" aria-pressed={water === "fault"} onClick={() => setWater("fault")}>
                  With leak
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
            <button
              type="button"
              onClick={() => {
                setPlaying(false);
                setTimeIndex(onset > 0 ? Math.max(0, onset - 4) : 0);
                setReset((x) => x + 1);
              }}
              title="Back to the start and the home view"
            >
              Reset
            </button>
          </footer>
          <p className="twin-note" data-testid="water-source">
            {state
              ? state === fault
                ? "Water: Core's simulation with the leak, every pipe (simulated, not measured)."
                : "Water: Core's model of the normal network, every pipe (simulated, not measured)."
              : "Water drawn still: no Core flow loaded."}{" "}
            Layout schematic; surroundings illustrative, not a real place.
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
        <IntroduceLeak pipe={leakFor} time_s={time_s[timeIndex] ?? null} onClose={() => setLeakFor(null)} />
      )}
    </main>
  );
}
