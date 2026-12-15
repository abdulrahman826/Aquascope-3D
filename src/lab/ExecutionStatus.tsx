import { useScenario } from "../scenario/ScenarioContext";
import { FAULTS } from "./faults";

/** Says exactly how the active library scenario was produced, or why it was rejected. Live sessions are shown in the
 * twin's incident panel, never here. */
export function ExecutionStatus() {
  const { execution: x, active } = useScenario();
  if (!x)
    return (
      <p className="muted" data-testid="exec-status" data-kind="none">
        No scenario loaded yet.
      </p>
    );
  if (x.kind === "failed")
    return (
      <div className="exec block fail" role="alert" data-testid="exec-status" data-kind="failed">
        <b>Library scenario rejected</b>
        <p>{x.error}</p>
        <p className="muted">Nothing from this attempt is shown. The previous scenario was cleared.</p>
      </div>
    );
  const s = active!;
  return (
    <div className="exec" data-testid="exec-status" data-kind={x.kind}>
      <span className="badge ok">PRE-GENERATED</span>{" "}
      <b>{FAULTS[s.spec.event_class]?.label ?? s.spec.event_class}</b>
      {s.spec.location ? ` at ${FAULTS[s.spec.event_class]?.where} ${s.spec.location}` : ""}
      <dl className="kvs">
        <dt>Produced by</dt>
        <dd>
          AquaScope Main {s.coreCommit.slice(0, 7)}
          {s.incident.core.dirty ? " (uncommitted working tree)" : ""}, library generated {s.generatedUtc}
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
          {s.checks.filter((c) => c.status === "pass").length}/{s.checks.length} checks passed · operator root{" "}
          {s.sha256.slice(0, 12)}…
        </dd>
      </dl>
      <p>
        Next: <a href="#/investigation">see what the AI concluded →</a>
      </p>
    </div>
  );
}
