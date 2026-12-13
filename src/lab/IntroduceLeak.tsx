import { useEffect, useRef, useState } from "react";
import type { ComponentRef } from "../domain/types";
import { liveHealth, liveRun, type JobStatus, type LiveHealth } from "../scenario/liveClient";
import { useScenario } from "../scenario/ScenarioContext";
import { clock } from "../ui/format";
import { ExecutionStatus } from "./ExecutionStatus";

/** The three presets are Core severities (0–1) the Scenario Library already uses; Core alone turns a severity into
 * a physical leak size and reports it with the result. */
export const LEAK_PRESETS = [
  { id: "low", label: "Small", severity: 0.2, text: "a slow leak; Core may find it hard to detect" },
  { id: "medium", label: "Medium", severity: 0.5, text: "a clear leak" },
  { id: "high", label: "Large", severity: 0.8, text: "a burst-sized leak" },
] as const;
type PresetId = (typeof LEAK_PRESETS)[number]["id"];
/** model mismatch for introduced leaks: the library's level, so results compare with its scenarios */
const MISMATCH = 0.05;

export type Phase = "waiting" | "running" | "completed" | "failed" | "unavailable";

/** Start time Core accepts for "at the selected time": within Core's range and on its report step, else null. */
export function startAt(t_s: number | null, range: number[] | undefined, step: number): number | null {
  if (t_s === null || !range || range.length < 2 || !(step > 0)) return null;
  const s = Math.round(t_s / step) * step;
  return s >= range[0]! && s <= range[1]! ? s : null;
}

/** "Introduce leak" for one pipe: a real AquaScope Core run through the local live proxy. Without the proxy, Core's
 * pre-generated run for the same pipe and size is offered instead, labelled as such; nothing is simulated here. */
export function IntroduceLeak({
  pipe,
  time_s,
  onClose,
}: {
  pipe: ComponentRef;
  /** the time shown on the timeline (s), when a scenario is open */
  time_s: number | null;
  onClose: () => void;
}) {
  const sc = useScenario();
  const id = pipe.slice(5);
  const cap = sc.manifest?.capabilities;
  const [health, setHealth] = useState<LiveHealth | null | undefined>(undefined);
  const [preset, setPreset] = useState<PresetId>("medium");
  const [when, setWhen] = useState<"core" | "selected">("core");
  const [phase, setPhase] = useState<Phase>("waiting");
  const [job, setJob] = useState<JobStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    void liveHealth().then((h) => {
      setHealth(h);
      if (!h) setPhase("unavailable");
    });
    box.current?.focus();
  }, []);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && phase !== "running" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [phase, onClose]);

  const valid = cap?.valid_locations.abrupt_leak?.includes(id) ?? false;
  const p = LEAK_PRESETS.find((x) => x.id === preset)!;
  const range = cap?.ranges.start_time_s;
  const step = cap?.ranges.start_time_step_s ?? 1800;
  const start = startAt(time_s, range, step);
  const lib = sc.manifest?.scenarios.find(
    (s) => s.event_class === "abrupt_leak" && s.location === id && s.severity_label === preset,
  );

  const run = async () => {
    if (!health || !valid) return;
    setPhase("running");
    setError(null);
    setJob(null);
    try {
      const { status, bytes, sim } = await liveRun(
        {
          event_class: "abrupt_leak",
          location: id,
          severity: p.severity,
          mismatch: MISMATCH,
          ...(when === "selected" && start !== null ? { start_time: start } : {}),
        },
        health,
        setJob,
      );
      await sc.acceptLive(bytes, { seconds: status.seconds ?? 0, steps: status.steps }, sim, {
        showTruth: true,
      });
      setPhase("completed");
      onClose();
    } catch (e) {
      setPhase("failed");
      setError((e as Error).message);
    }
  };

  return (
    <div className="modal-backdrop" role="presentation">
      <div
        className="modal panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="leak-title"
        ref={box}
        tabIndex={-1}
        data-testid="introduce-leak"
        data-phase={phase}
      >
        <h2 id="leak-title">Introduce a leak on pipe {id}</h2>
        <p>
          AquaScope Core simulates EPANET Net1 for 72 hours with a leak on this pipe, then runs its own
          detection and diagnosis from the network's 6 sensors, without being told where the leak is. This app
          draws the result; it calculates nothing itself.
        </p>
        {!valid && (
          <p className="block warn" role="alert">
            Core does not accept a leak on pipe {id}
            {id === "110" ? " (the tank riser)" : ""}. Leak pipes:{" "}
            {cap?.valid_locations.abrupt_leak?.join(", ")}.
          </p>
        )}
        <fieldset className="seg" aria-label="Leak size" disabled={phase === "running"}>
          <legend>Leak size</legend>
          {LEAK_PRESETS.map((x) => (
            <label key={x.id}>
              <input
                type="radio"
                name="leak-size"
                checked={preset === x.id}
                onChange={() => setPreset(x.id)}
              />{" "}
              <b>{x.label}</b>{" "}
              <small>
                Core severity {x.severity}: {x.text}
              </small>
            </label>
          ))}
        </fieldset>
        <fieldset className="seg" aria-label="Start time" disabled={phase === "running" || !health}>
          <legend>Start time</legend>
          <label>
            <input type="radio" name="leak-when" checked={when === "core"} onChange={() => setWhen("core")} />{" "}
            Let Core choose{" "}
            <small>
              between {range ? `${clock(range[0]!)} and ${clock(range[1]!)}` : "its limits"}, from the run's
              seed
            </small>
          </label>
          <label className={start === null ? "disabled" : ""}>
            <input
              type="radio"
              name="leak-when"
              disabled={start === null}
              checked={when === "selected"}
              onChange={() => setWhen("selected")}
            />{" "}
            At the selected time{" "}
            <small>
              {start !== null
                ? clock(start)
                : time_s === null
                  ? "open a scenario to pick a time on its timeline"
                  : `${clock(time_s)} is outside Core's range`}
            </small>
          </label>
        </fieldset>
        <p className="foot">
          Core turns the severity into a physical leak size and reports it with the result. Model mismatch{" "}
          {MISMATCH}, sensor noise 0.1 m, new seed (9,000,000+, never a benchmark case).
        </p>

        <div className="lifecycle" aria-live="polite" data-testid="leak-phase">
          <b>
            {phase === "waiting" && "Ready: nothing has been sent to Core."}
            {phase === "running" && "Core is running the simulation…"}
            {phase === "completed" && "Core finished; loading its result."}
            {phase === "failed" && "Core's run failed. Nothing was loaded."}
            {phase === "unavailable" &&
              (health === undefined ? "Checking for AquaScope Core…" : "AquaScope Core is not running here.")}
          </b>
          {phase === "running" && <ExecutionStatus job={job} />}
          {error && (
            <p role="alert" className="block fail">
              {error}
            </p>
          )}
        </div>

        {phase === "unavailable" && health === null && (
          <div className="block">
            <p>
              A new simulation needs the local Core proxy (<code>npm run live</code>, see the runbook).
              Without it, nothing new can be simulated.
            </p>
            {lib ? (
              <p>
                Core has already simulated a <b>{p.label.toLowerCase()}</b> leak on pipe {id} for the Scenario
                Library (start time chosen by Core).{" "}
                <button
                  type="button"
                  className="primary"
                  disabled={sc.loading !== null}
                  onClick={() => void sc.loadFromLibrary(lib.key, { showTruth: true }).then(onClose)}
                >
                  Load Core's pre-generated run
                </button>
              </p>
            ) : (
              <p className="muted">The library has no pre-generated run for this pipe and size.</p>
            )}
          </div>
        )}

        <div className="modal-actions">
          <button type="button" onClick={onClose} disabled={phase === "running"}>
            {phase === "running" ? "Waiting for Core…" : "Cancel"}
          </button>
          {health && (
            <button
              type="button"
              className="primary"
              disabled={!valid || phase === "running"}
              onClick={() => void run()}
              data-testid="leak-run"
            >
              {phase === "failed" ? "Try again" : "Run on AquaScope Core"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
