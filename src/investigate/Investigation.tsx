import { useMemo, useState } from "react";
import { FAULTS } from "../lab/faults";
import type { Stage } from "../player/machine";
import { StagePanel, Stepper } from "../player/StagePanel";
import { stageMarkers } from "../player/stageMarkers";
import { useScenario } from "../scenario/ScenarioContext";
import type { LoadedScenario } from "../scenario/loadScenario";
import type { Marker } from "../scene/NetworkScene";
import { clock, refLabel } from "../ui/format";
import { Workstation } from "../ui/Workstation";

export function NoScenario({ what }: { what: string }) {
  const { execution } = useScenario();
  return (
    <main className="screen" aria-label={what}>
      <section className="panel narrow" data-testid="no-scenario">
        <h1>{what}</h1>
        <p>
          No scenario is loaded
          {execution?.kind === "failed" ? " (the last attempt failed; see the Fault Laboratory)" : ""}.
        </p>
        <a className="button primary" href="#/lab">
          Create a fault
        </a>
      </section>
    </main>
  );
}

/** Investigation events in time order. Fault onset is simulator truth and appears only when truth is shown. */
function Events({ s, truth }: { s: LoadedScenario; truth: boolean }) {
  const inc = s.incident;
  const det = inc.diagnosis.detector;
  const n = inc.time_s.length;
  const ev: { t: number | null; what: string; kind: string }[] = [
    {
      t: inc.time_s[0]!,
      what: `Telemetry starts: ${n} samples every ${(inc.time_s[1]! - inc.time_s[0]!) / 60} min from 6 sensors`,
      kind: "observed",
    },
    {
      t: det.referencePeriod_s[1],
      what: "Day 1 ends: the reference period the detector learns from (it never alarms here)",
      kind: "model",
    },
    ...(truth && s.truth.truth.start_s !== null
      ? [
          {
            t: s.truth.truth.start_s,
            what: `Fault injected: ${FAULTS[s.truth.truth.eventClass]?.label ?? s.truth.truth.eventClass} at ${refLabel(s.truth.truth.location)} (simulator truth)`,
            kind: "truth",
          },
        ]
      : []),
    {
      t: det.alarm ? det.firstAlarm_s : null,
      what: det.alarm
        ? `Detector first alarms (${det.alarmEpisodes} alarm episode${det.alarmEpisodes === 1 ? "" : "s"})`
        : "Detector never alarmed",
      kind: "model",
    },
    { t: inc.time_s[n - 1]!, what: `Telemetry ends; Core diagnoses: ${inc.diagnosis.status}`, kind: "model" },
    {
      t: null,
      what: inc.measurement
        ? `Recommended gauge at ${refLabel(inc.measurement.node)}: simulated reading ${inc.measurement.reading_m.toFixed(2)} m (${inc.investigation.measurementWindow})`
        : "No measurement: Core recommended no gauge",
      kind: "measure",
    },
    {
      t: null,
      what: `Confirmation: ${inc.confirmation.status}${inc.confirmation.location ? ` at ${refLabel(inc.confirmation.location)}` : ""}`,
      kind: "model",
    },
  ];
  return (
    <section className="panel" aria-label="Investigation timeline">
      <h2>Investigation timeline</h2>
      <ol className="events" data-testid="events">
        {ev.map((e, i) => (
          <li key={i} className={`ev ${e.kind}`}>
            <span className="num">{e.t === null ? "after 72 h" : clock(e.t)}</span> {e.what}
          </li>
        ))}
      </ol>
      <p className="foot">
        The detector scores {det.score.v.length} of the {n} samples: score <i>i</i> belongs to sample <i>i</i>
        ; the last sample has no score and is not padded.
      </p>
    </section>
  );
}

function TruthCompare({ s }: { s: LoadedScenario }) {
  const top = s.incident.diagnosis.hypotheses[0];
  const t = s.truth.truth;
  const conf = s.incident.confirmation;
  const yes = (b: boolean) => (b ? "yes" : "no");
  return (
    <section
      className="panel truth"
      aria-label="AI conclusion vs injected fault"
      data-visibility="simulator_truth"
    >
      <h2>AI conclusion vs the fault you injected</h2>
      <table className="outcomes">
        <tbody>
          <tr>
            <th>Injected (simulator truth)</th>
            <td>
              {FAULTS[t.eventClass]?.label ?? t.eventClass} at {refLabel(t.location)}
            </td>
          </tr>
          <tr>
            <th>AI top hypothesis</th>
            <td>
              {top ? `${top.label} at ${top.locations.map(refLabel).join(", ") || "no location"}` : "none"}
            </td>
          </tr>
          <tr>
            <th>Same fault type</th>
            <td data-testid="class-match">{top ? yes(top.eventClass === t.eventClass) : "—"}</td>
          </tr>
          <tr>
            <th>Confirmed location</th>
            <td>
              {conf.location
                ? `${refLabel(conf.location)} · matches injected: ${yes(conf.location === t.location)}`
                : `none (${conf.status})`}
            </td>
          </tr>
        </tbody>
      </table>
      <p className="foot">Simple equality of labels, computed here; all inputs come from Core.</p>
    </section>
  );
}

export function Investigation() {
  const { active: s, showTruth, setShowTruth } = useScenario();
  const [stage, setStage] = useState<Exclude<Stage, "decision">>("diagnosis");
  const markers = useMemo((): Marker[] => {
    if (!s) return [];
    const m = stageMarkers(s.incident, stage);
    return showTruth && s.truth.truth.location
      ? [
          ...m,
          {
            ref: s.truth.truth.location,
            kind: "truth",
            label: `injected: ${FAULTS[s.truth.truth.eventClass]?.label ?? ""}`,
          },
        ]
      : m;
  }, [s, stage, showTruth]);
  if (!s) return <NoScenario what="Investigation" />;
  const go = (st: Stage) => (st === "decision" ? (location.hash = "#/interventions") : setStage(st));
  return (
    <main className="screen workspace" aria-label="Investigation">
      <Workstation
        key={s.sha256}
        incident={s.incident}
        markers={markers}
        revealed={showTruth ? s.truth : null}
        side={
          <>
            <section className="panel">
              <label className="truth-toggle">
                <input type="checkbox" checked={showTruth} onChange={(e) => setShowTruth(e.target.checked)} />{" "}
                Show the injected fault (simulator truth)
              </label>
              <p className="foot">
                Off by default so you can judge the AI first. Core never sees this when diagnosing.
              </p>
            </section>
            <Stepper stage={stage} onStage={go} />
            <StagePanel
              incident={s.incident}
              stage={stage}
              onStage={go}
              choice={null}
              onChoose={() => {}}
              onLock={() => {}}
              confirming={false}
              setConfirming={() => {}}
            />
            {showTruth && <TruthCompare s={s} />}
            <Events s={s} truth={showTruth} />
          </>
        }
      />
    </main>
  );
}
