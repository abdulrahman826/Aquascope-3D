import { useEffect, useRef, useState } from "react";
import type { ComponentRef } from "../domain/types";
import { useLive } from "../live/LiveContext";
import { mainCapabilities, mainHealth, type MainHealth } from "../live/mainClient";
import { capabilitiesFromMain, type Capabilities } from "../scenario/loadScenario";
import { useScenario } from "../scenario/ScenarioContext";
import { clock } from "../ui/format";

/** The three presets are Main severities (0–1); Main alone turns a severity into a physical leak size and reports it
 * (in the reveal). */
export const LEAK_PRESETS = [
  { id: "low", label: "Small", severity: 0.2, text: "a slow leak; Main may find it hard to detect" },
  { id: "medium", label: "Medium", severity: 0.5, text: "a clear leak" },
  { id: "high", label: "Large", severity: 0.8, text: "a burst-sized leak" },
] as const;
type PresetId = (typeof LEAK_PRESETS)[number]["id"];
/** model mismatch for introduced leaks: one of Main's benchmark levels (Main accepts 0, 0.05, 0.15) */
const MISMATCH = 0.05;

/** Start time Main accepts for "at the selected time": within Main's range and on its report step, else null. */
export function startAt(t_s: number | null, range: number[] | undefined, step: number): number | null {
  if (t_s === null || !range || range.length < 2 || !(step > 0)) return null;
  const s = Math.round(t_s / step) * step;
  return s >= range[0]! && s <= range[1]! ? s : null;
}

/** "Introduce leak" for one pipe: a real AquaScope Main run (live session API). Without Main, Main's pre-generated
 * library run for the same pipe and size is offered instead, labelled as such; nothing is simulated here. */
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
  const live = useLive();
  const id = pipe.slice(5);
  const [health, setHealth] = useState<MainHealth | null | undefined>(undefined);
  const [cap, setCap] = useState<Capabilities | null>(sc.manifest?.capabilities ?? null);
  const [preset, setPreset] = useState<PresetId>("medium");
  const [when, setWhen] = useState<"main" | "selected">("main");
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    void mainHealth().then(async (h) => {
      setHealth(h);
      if (h)
        try {
          setCap(capabilitiesFromMain(await mainCapabilities()));
        } catch {
          /* keep the library's copy of Main's capabilities */
        }
    });
    box.current?.focus();
  }, []);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);

  const valid = cap?.valid_locations.abrupt_leak?.includes(id) ?? false;
  const p = LEAK_PRESETS.find((x) => x.id === preset)!;
  const range = cap?.ranges.start_time_s;
  const step = cap?.ranges.start_time_step_s ?? 1800;
  const start = startAt(time_s, range, step);
  const lib = sc.manifest?.scenarios.find(
    (s) => s.event_class === "abrupt_leak" && s.location === id && s.severity_label === preset,
  );

  const run = () => {
    if (!health || !valid) return;
    const request = {
      event_class: "abrupt_leak",
      location: id,
      severity: p.severity,
      mismatch: MISMATCH,
      ...(when === "selected" && start !== null ? { start_time: start } : {}),
    };
    sc.clear(); // the live session replaces any library scenario on the twin
    void live.start(request, {
      label: `a ${p.label.toLowerCase()} leak on pipe ${id}${when === "selected" && start !== null ? ` from ${clock(start)}` : ""}`,
      request,
    });
    onClose();
    window.location.assign("#/"); // the live journey (observe, investigate, decide, outcome) runs in the 3D twin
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
        data-phase={health === undefined ? "checking" : health ? "ready" : "unavailable"}
      >
        <h2 id="leak-title">Introduce a leak on pipe {id}</h2>
        <p>
          AquaScope Main simulates EPANET Net1 for 72 hours with a leak on this pipe, then works only from the
          network's 6 sensors, without being told where the leak is. This app draws the result; it calculates
          nothing itself.
        </p>
        {!valid && cap && (
          <p className="block warn" role="alert">
            Main does not accept a leak on pipe {id}
            {id === "110" ? " (the tank riser)" : ""}. Leak pipes:{" "}
            {cap.valid_locations.abrupt_leak?.join(", ")}.
          </p>
        )}
        <fieldset className="seg" aria-label="Leak size">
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
                Main severity {x.severity}: {x.text}
              </small>
            </label>
          ))}
        </fieldset>
        <fieldset className="seg" aria-label="Start time" disabled={!health}>
          <legend>Start time</legend>
          <label>
            <input type="radio" name="leak-when" checked={when === "main"} onChange={() => setWhen("main")} />{" "}
            Let Main choose{" "}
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
                  : `${clock(time_s)} is outside Main's range`}
            </small>
          </label>
        </fieldset>
        <p className="foot">
          Model mismatch {MISMATCH}, sensor noise 0.1 m. Main draws a fresh seed (9,000,001+, never a
          benchmark case).
        </p>

        <div className="lifecycle" aria-live="polite" data-testid="leak-phase">
          <b>
            {health === undefined
              ? "Checking for AquaScope Main…"
              : health
                ? "Ready: nothing has been sent to Main."
                : "AquaScope Main is not running here."}
          </b>
        </div>

        {health === null && (
          <div className="block">
            <p>
              A new simulation needs AquaScope Main (<code>python -m aquascope.serve</code>, see the runbook).
              Without it, nothing new can be simulated.
            </p>
            {lib ? (
              <p>
                Main has already simulated a <b>{p.label.toLowerCase()}</b> leak on pipe {id} for the Scenario
                Library (start time chosen by Main).{" "}
                <button
                  type="button"
                  className="primary"
                  disabled={sc.loading !== null}
                  onClick={() => void sc.loadFromLibrary(lib.key, { showTruth: true }).then(onClose)}
                >
                  Load Main's pre-generated run
                </button>
              </p>
            ) : (
              <p className="muted">The library has no pre-generated run for this pipe and size.</p>
            )}
          </div>
        )}

        <div className="modal-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          {health && (
            <button type="button" className="primary" disabled={!valid} onClick={run} data-testid="leak-run">
              Run on AquaScope Main
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
