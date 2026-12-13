import type { JobStatus } from "../scenario/liveClient";
import { useScenario } from "../scenario/ScenarioContext";
import { FAULTS } from "./faults";

/** Says exactly how the active scenario was produced: pre-generated, live (with Core's real step times) or failed. */
export function ExecutionStatus({ job }: { job: JobStatus | null }) {
  const { execution: x, active } = useScenario();
  if (job)
    return (
      <div className="exec running" data-testid="exec-status" data-kind="running">
        <span className="running-dot" aria-hidden="true" />
        <b>Live Core is running</b> · {job.steps.length} steps reported
        <ol className="steps">
          {job.steps.map((s, i) => (
            <li key={i}>
              {s.name} <span className="num">{s.seconds.toFixed(2)} s</span>
            </li>
          ))}
        </ol>
      </div>
    );
  if (!x)
    return (
      <p className="muted" data-testid="exec-status" data-kind="none">
        No scenario loaded yet.
      </p>
    );
  if (x.kind === "failed")
    return (
      <div className="exec block fail" role="alert" data-testid="exec-status" data-kind="failed">
        <b>{x.source === "live" ? "Live run failed" : "Library scenario rejected"}</b>
        <p>{x.error}</p>
        <p className="muted">Nothing from this attempt is shown. The previous scenario was cleared.</p>
      </div>
    );
  const s = active!;
  return (
    <div className="exec" data-testid="exec-status" data-kind={x.kind}>
      <span className={`badge ${x.kind === "live" ? "live" : "ok"}`}>
        {x.kind === "live" ? "LIVE · computed now" : "PRE-GENERATED"}
      </span>{" "}
      <b>{FAULTS[s.spec.event_class]?.label ?? s.spec.event_class}</b>
      {s.spec.location ? ` at ${FAULTS[s.spec.event_class]?.where} ${s.spec.location}` : ""}
      <dl className="kvs">
        <dt>Produced by</dt>
        <dd>
          AquaScope Core {s.coreCommit.slice(0, 7)} (
          {x.kind === "live" ? "local isolated copy, just now" : `library, generated ${s.generatedUtc}`})
        </dd>
        <dt>Core compute time</dt>
        <dd>
          {x.kind === "live"
            ? `${x.jobSeconds.toFixed(1)} s end to end`
            : `${s.coreCompute_s.toFixed(1)} s when generated`}
        </dd>
        <dt>Scenario id</dt>
        <dd>
          <code>{s.scenarioId}</code>
        </dd>
        <dt>Spec</dt>
        <dd>
          severity {s.spec.severity} · model mismatch {s.spec.mismatch} · seed {s.spec.seed}
        </dd>
        <dt>Integrity</dt>
        <dd>
          {s.checks.filter((c) => c.status === "pass").length}/{s.checks.length} checks passed · sha256{" "}
          {s.sha256.slice(0, 12)}…
        </dd>
      </dl>
      {x.kind === "live" && (
        <ol className="steps">
          {x.steps.map((st, i) => (
            <li key={i}>
              {st.name} <span className="num">{st.seconds.toFixed(2)} s</span>
            </li>
          ))}
        </ol>
      )}
      <p>
        Next: <a href="#/investigation">see what the AI concluded →</a>
      </p>
    </div>
  );
}
