import { useState } from "react";
import { FAULTS } from "../lab/faults";
import { clock } from "../ui/format";
import { useLive, type LiveError } from "./LiveContext";

const DIAG_TEXT: Record<string, string> = {
  CONFIDENT: "Main is confident in one explanation",
  AMBIGUOUS_DIAGNOSIS: "Two explanations compete; Main will not choose between them on this evidence",
  INSUFFICIENT_EVIDENCE: "Main abstains from a diagnosis: the evidence is insufficient",
};
const GATE_TEXT: Record<string, string> = {
  CONFIRMED_BY_INVESTIGATION: "Confirmed by the measurement: hydraulic actions are unlocked",
  OPERATOR_CONFIRMED: "Confirmed by a named operator (recorded, not verified by AquaScope): actions unlocked",
  CONFIDENT_BUT_UNVERIFIED: "Confident but not confirmed: hydraulic actions stay locked",
  INSUFFICIENT_EVIDENCE: "Not confirmed: hydraulic actions stay locked",
};
const DECISION = {
  act_now: { title: "Act now", cls: "act" },
  investigate: { title: "Investigate further", cls: "inv" },
  abstain: { title: "Abstain: take no action", cls: "abs" },
} as const;
const ACTION = (kind: string, target: string | null) =>
  kind === "isolate_pipe"
    ? `Isolate pipe ${target}`
    : kind === "restore_valve"
      ? `Re-open the valve on pipe ${target}`
      : kind === "restore_pump"
        ? `Restore pump ${target}`
        : "No action";
const label = (cls: string) => FAULTS[cls]?.label ?? cls;
const pct = (p: number | null | undefined) =>
  p === null || p === undefined ? "—" : `${Math.round(p * 100)} %`;
const num = (v: unknown, d = 1, u = "") =>
  typeof v === "number" && Number.isFinite(v) ? `${v.toFixed(d)}${u}` : "not reported";

function ErrorBlock({ e, onRetry, onReset }: { e: LiveError; onRetry?: () => void; onReset: () => void }) {
  const advice: Record<string, string> = {
    unavailable:
      "Start AquaScope Main (python -m aquascope.serve) and try again. This app simulates nothing itself.",
    restarted: "Main restarted, so this session and its results no longer exist. Start a new run.",
    expired: "The session expired on Main (idle too long) or was deleted. Start a new run.",
    timeout: "Main did not finish in time. The run is treated as failed; nothing from it is shown.",
    invalid_data: "Main's data failed this app's verification. Nothing from it is shown.",
    http: "Main refused the request. Its message is shown unchanged.",
    client: "The app could not complete the step.",
  };
  return (
    <div className="block fail" role="alert" data-testid="live-error" data-kind={e.kind}>
      <b>{e.message}</b>
      <p>{advice[e.kind]}</p>
      {onRetry && (
        <button type="button" onClick={onRetry}>
          Try again
        </button>
      )}{" "}
      <button type="button" onClick={onReset}>
        Start over
      </button>
    </div>
  );
}

/** The live incident: what Main did, what it concluded, what the operator decided and what happened. Compact; detail on
 * demand. Every value shown comes from Main's verified responses. */
export function LivePanel({
  onReplay,
  onShowAfter,
  period,
}: {
  onReplay: () => void;
  onShowAfter: () => void;
  period: "record" | "after";
}) {
  const L = useLive();
  const [key, setKey] = useState("");
  const [opForm, setOpForm] = useState<{ hyp: string; id: string; note: string } | null>(null);
  const [pendingApprove, setPendingApprove] = useState<{ kind: string; target: string } | null>(null);
  if (L.phase === "idle") return null;
  const op = L.operator;
  const inc = op?.incident;
  const steps = L.status?.steps ?? [];
  const running = ["starting", "simulating", "investigating", "confirming", "deciding", "executing"].includes(
    L.phase,
  );
  const retry =
    L.failedStep === "start" && L.author
      ? () => void L.start(L.author!.request, L.author!)
      : L.failedStep === "investigate"
        ? () => void L.investigate()
        : undefined;
  const supported = (L.status?.supported_interventions ?? []).filter((x) => x.kind !== "none");
  const rows = new Map<string, Record<string, unknown>>(
    ((op?.plan?.ranked ?? []) as Record<string, unknown>[]).map((r) => [`${r.kind}:${r.target}`, r]),
  );
  const hyps = inc
    ? inc.diagnosis.hypotheses
        .filter((h) => h.locations.length > 0)
        .flatMap((h) => h.locations.slice(0, 2).map((loc) => ({ cls: h.eventClass, loc: loc.slice(5) })))
    : [];
  const truth = L.reveal?.revealed.truth;
  const matched =
    truth && inc
      ? inc.confirmation.location === truth.location ||
        (inc.diagnosis.hypotheses[0]?.locations[0] ?? null) === truth.location
      : null;

  return (
    <aside className="live-panel" aria-label="Live incident" data-testid="live-panel" data-phase={L.phase}>
      <header>
        <b>Incident · AquaScope Main (live)</b>
        <button type="button" className="inline" onClick={() => void L.reset()} data-testid="live-reset">
          Reset
        </button>
      </header>
      {L.author && (
        <p className="author" data-testid="author-note">
          <span className="k">You introduced</span> {L.author.label}.{" "}
          <small>Main is not told what or where; it works only from the 6 sensors.</small>
        </p>
      )}
      {L.error && (
        <ErrorBlock e={L.error} {...(retry ? { onRetry: retry } : {})} onReset={() => void L.reset()} />
      )}

      {running && (
        <div className="live-run" role="status" data-testid="live-running">
          <span className="running-dot" aria-hidden="true" />
          {L.phase === "starting" || L.phase === "simulating"
            ? "Main is simulating 72 hours of the network…"
            : L.phase === "investigating"
              ? "Main is diagnosing, choosing a measurement and applying its confirmation gate…"
              : L.phase === "confirming"
                ? "Main is re-planning on the operator's confirmation…"
                : "Main is simulating the decided action on the network…"}
          {steps.length > 0 && (
            <ol className="steps">
              {steps.map((s, i) => (
                <li key={i}>
                  {s.name} <span className="num">{s.seconds.toFixed(2)} s</span>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}

      {L.observation && !op && L.phase === "observed" && (
        <section data-testid="live-observed">
          <p>
            Main simulated the network for 72 hours. The coloured sensor housings show how far each of the 6
            instruments drifts from Main's model of the normal network. Play the timeline to watch.
          </p>
          <button
            type="button"
            className="primary"
            onClick={() => void L.investigate()}
            data-testid="live-investigate"
          >
            Investigate
          </button>
        </section>
      )}

      {inc && op && (
        <section className="findings" data-testid="live-findings">
          <h3>Main's findings</h3>
          <p data-testid="live-diagnosis" data-status={inc.diagnosis.status}>
            <b>{DIAG_TEXT[inc.diagnosis.status] ?? inc.diagnosis.status}.</b>{" "}
            {inc.diagnosis.hypotheses.slice(0, 2).map((h, i) => (
              <span key={i}>
                {i > 0 && " · "}
                {label(h.eventClass)} {pct(h.classProbability)}
                {h.locations.length > 0 &&
                  ` (${h.locations
                    .slice(0, 3)
                    .map((l) => l.slice(5))
                    .join(", ")})`}
              </span>
            ))}
          </p>
          {inc.diagnosis.detector.firstAlarm_s !== null && (
            <p className="muted">First anomaly alarm at {clock(inc.diagnosis.detector.firstAlarm_s)}.</p>
          )}
          <p data-testid="live-measurement">
            {inc.measurement
              ? `Main measured junction ${inc.measurement.node.slice(5)}: ${inc.measurement.reading_m.toFixed(2)} m (a simulated field reading)${inc.measurement.resolvedTo ? ` → ${inc.measurement.resolvedTo}` : ""}.`
              : "No measurement location could separate the competing explanations."}
            {inc.measurement?.warning && <span className="warn"> {inc.measurement.warning}</span>}
          </p>
          <p className="gate" data-testid="live-gate" data-status={inc.confirmation.status}>
            {GATE_TEXT[inc.confirmation.status] ?? inc.confirmation.status}
            {op.operatorConfirmation && ` (by ${op.operatorConfirmation.operator_id})`}.
          </p>
          <div
            className={`decision ${DECISION[op.decision.kind].cls}`}
            data-testid="live-decision"
            data-kind={op.decision.kind}
          >
            <span className="k">Main's decision</span>
            <b>{DECISION[op.decision.kind].title}</b>
            <p>{op.decision.summary}</p>
            {op.decision.field_tasks.length > 0 && (
              <ul>
                {op.decision.field_tasks.map((t, i) => (
                  <li key={i}>{t.description ?? t.kind}</li>
                ))}
              </ul>
            )}
            {op.automatic?.decision && op.automatic.decision.kind !== op.decision.kind && (
              <p className="muted">
                Before the operator's confirmation, Main's decision was: {op.automatic.decision.kind}.
              </p>
            )}
          </div>
          <details>
            <summary>Uncertainty and provenance</summary>
            <p>{inc.diagnosis.reason}</p>
            <p className="muted">
              Probabilities: {inc.diagnosis.probabilitySemantics}. Threshold {inc.diagnosis.threshold}.
              Package {op.packageId}, operator root {op.operatorRoot.slice(0, 12)}…,{" "}
              {op.checks.filter((c) => c.status === "pass").length}/{op.checks.length} checks passed. Main{" "}
              {inc.core.commit.slice(0, 7)}
              {inc.core.dirty ? " (uncommitted working tree)" : ""}.
            </p>
          </details>
        </section>
      )}

      {L.phase === "decision_ready" && op && !L.status?.decision && (
        <section className="decide" data-testid="live-decide">
          <h3>Your decision</h3>
          {supported.length > 0 ? (
            <ul className="actions">
              {supported.map((s) => {
                const r = rows.get(`${s.kind}:${s.target}`);
                return (
                  <li key={`${s.kind}:${s.target}`}>
                    <b>{ACTION(s.kind, s.target)}</b>{" "}
                    <small>
                      predicted: leak volume avoided {num(r?.leak_volume_avoided_m3, 0, " m³")}, minimum
                      pressure margin {num(r?.min_pressure_margin_m, 1, " m")}
                    </small>{" "}
                    <button
                      type="button"
                      className="primary"
                      onClick={() => setPendingApprove({ kind: s.kind, target: s.target! })}
                      data-testid={`approve-${s.kind}-${s.target}`}
                    >
                      Approve
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="muted" data-testid="live-nothing-approvable">
              Main's confirmation gate allows no hydraulic action on this evidence.
            </p>
          )}
          {pendingApprove && (
            <div className="block warn" role="dialog" aria-label="Confirm approval">
              Approve <b>{ACTION(pendingApprove.kind, pendingApprove.target)}</b>? Main will simulate it on
              the network (a simulation, not an operational instruction). One decision per incident.{" "}
              <button
                type="button"
                className="danger"
                onClick={() => {
                  const iv = pendingApprove;
                  setPendingApprove(null);
                  void L.decide({ action: "approve", intervention: iv });
                }}
                data-testid="confirm-approve"
              >
                Confirm
              </button>{" "}
              <button type="button" onClick={() => setPendingApprove(null)}>
                Cancel
              </button>
            </div>
          )}
          <p>
            <button
              type="button"
              onClick={() => void L.decide({ action: "abstain" })}
              data-testid="live-abstain"
            >
              Abstain (no action)
            </button>{" "}
            <button
              type="button"
              onClick={() => void L.decide({ action: "reject" })}
              data-testid="live-reject"
            >
              Reject Main's proposal
            </button>
          </p>
          {op.decision.kind !== "act_now" && hyps.length > 0 && (
            <div className="opconfirm">
              <button
                type="button"
                aria-expanded={opForm !== null}
                onClick={() => setOpForm(opForm ? null : { hyp: "", id: "", note: "" })}
                data-testid="live-opconfirm-toggle"
              >
                Confirm a fault yourself (operator assertion)
              </button>
              {opForm && (
                <form
                  className="opform"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const [cls, loc] = opForm.hyp.split("@");
                    if (!cls || !opForm.id.trim()) return;
                    void L.confirmAsOperator({
                      event_class: cls,
                      location: loc ?? null,
                      operator_id: opForm.id,
                      note: opForm.note,
                    });
                    setOpForm(null);
                  }}
                >
                  <p className="muted">
                    This records your own assertion with your name. AquaScope does not verify it; Main
                    re-plans on it and keeps its automatic result for comparison.
                  </p>
                  <select
                    required
                    value={opForm.hyp}
                    onChange={(e) => setOpForm({ ...opForm, hyp: e.target.value })}
                    aria-label="Fault to confirm"
                  >
                    <option value="">Choose one of Main's explanations…</option>
                    {hyps.map((h) => (
                      <option key={`${h.cls}@${h.loc}`} value={`${h.cls}@${h.loc}`}>
                        {label(h.cls)} at {h.loc}
                      </option>
                    ))}
                  </select>
                  <input
                    required
                    placeholder="Your operator id"
                    value={opForm.id}
                    maxLength={64}
                    onChange={(e) => setOpForm({ ...opForm, id: e.target.value })}
                    aria-label="Operator id"
                  />
                  <input
                    placeholder="Note (what you found)"
                    value={opForm.note}
                    maxLength={500}
                    onChange={(e) => setOpForm({ ...opForm, note: e.target.value })}
                    aria-label="Note"
                  />
                  <button type="submit">Record confirmation</button>
                </form>
              )}
            </div>
          )}
        </section>
      )}

      {L.outcome && (
        <section className="outcome" data-testid="live-outcome" data-verdict={L.outcome.verdict}>
          <h3>Outcome</h3>
          <p>
            <b>{L.outcome.summary}</b>
          </p>
          <dl className="kvs">
            <dt>Action</dt>
            <dd>
              {ACTION(L.outcome.run.intervention.kind, L.outcome.run.intervention.target?.slice(5) ?? null)}
            </dd>
            <dt>Leak flow after</dt>
            <dd>{num(L.outcome.run.outcome.actual_leak_flow_L_s, 2, " L/s")}</dd>
            <dt>Lowest pressure after</dt>
            <dd>{num(L.outcome.run.outcome.actual_min_pressure_m, 1, " m")}</dd>
            <dt>Service constraints</dt>
            <dd>
              {L.outcome.run.outcome.actual_passed_constraints === true
                ? "all passed"
                : L.outcome.run.outcome.actual_passed_constraints === false
                  ? "at least one failed"
                  : "not reported"}
            </dd>
          </dl>
          <p className="muted">{L.outcome.label}</p>
          {period === "record" ? (
            <button type="button" onClick={onShowAfter} data-testid="live-show-after">
              Show the 24 h after the decision
            </button>
          ) : (
            <button type="button" onClick={onReplay}>
              Back to the 72 h record
            </button>
          )}
        </section>
      )}

      {L.status?.decision && L.status.available.reveal && !L.reveal && (
        <section className="reveal" data-testid="live-reveal">
          <h3>Facilitator: reveal the truth</h3>
          <p className="muted">
            Needs the facilitator key (AquaScope Main: backend/data/live/reveal_key.txt). Main checks it; this
            app never stores it.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (key) void L.revealTruth(key).then(() => setKey(""));
            }}
          >
            <input
              type="password"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              aria-label="Facilitator key"
              autoComplete="off"
            />
            <button type="submit" disabled={!key || L.revealing} data-testid="live-reveal-go">
              {L.revealing ? "Verifying…" : "Reveal"}
            </button>
          </form>
          {L.revealError && (
            <p className="block fail" role="alert" data-testid="live-reveal-error">
              {L.revealError}
            </p>
          )}
        </section>
      )}

      {truth && (
        <section className="truth" data-testid="live-truth">
          <h3>The truth (revealed)</h3>
          <p>
            <b>
              {label(truth.eventClass)}
              {truth.location ? ` at ${truth.location.slice(5)}` : ""}
            </b>
            {truth.start_s !== null && `, from ${clock(truth.start_s)}`}, severity {truth.severity}.{" "}
            {typeof truth.physical.diameter_m === "number" &&
              `Leak opening ${(Number(truth.physical.diameter_m) * 1000).toFixed(1)} mm.`}
          </p>
          <p data-testid="live-matched">
            {matched === null
              ? ""
              : matched
                ? "Main's leading location matches the truth."
                : "Main's leading location does NOT match the truth."}{" "}
            <small>The revealed truth matches the commitment Main published before the decision.</small>
          </p>
          <table className="outcomes">
            <thead>
              <tr>
                <th>Policy</th>
                <th>Action</th>
                <th>Resolved</th>
                <th>Ineffective or harmful</th>
              </tr>
            </thead>
            <tbody>
              {(["act_now", "investigate", "abstain"] as const).map((k) => {
                const o = L.reveal!.revealed.outcomes[k];
                const f = Object.fromEntries(o.fields.map((x) => [x.field, x.value]));
                return (
                  <tr key={k}>
                    <td>
                      {k === "act_now"
                        ? "Act at once"
                        : k === "investigate"
                          ? "Main's gated pipeline"
                          : "Do nothing"}
                    </td>
                    <td>{ACTION(o.intervention.kind, o.intervention.target?.slice(5) ?? null)}</td>
                    <td>{f.resolved === null ? "n/a" : f.resolved ? "yes" : "no"}</td>
                    <td>{f.ineffective_or_harmful ? "yes" : "no"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}

      {(L.phase === "verified" || L.phase === "decision_ready" || L.phase === "observed") && (
        <p className="replay">
          <button type="button" onClick={onReplay} data-testid="live-replay">
            Replay from the start
          </button>
        </p>
      )}
    </aside>
  );
}
