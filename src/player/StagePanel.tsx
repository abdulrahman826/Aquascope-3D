import type { ChoiceId, Intervention, OperatorIncident } from "../domain/types";
import { CHOICES } from "../domain/types";
import { Prov } from "../ui/Prov";
import { clock, fmt, pct, refLabel } from "../ui/format";
import { STAGES, type Stage } from "./machine";

export const CHOICE_TEXT: Record<ChoiceId, { title: string; what: string }> = {
  act_now: { title: "Act now", what: "Intervene on the AI's top-ranked hypothesis without investigating." },
  investigate: {
    title: "Investigate, then act",
    what: "Intervene on what the simulated measurement and confirmation resolved.",
  },
  abstain: { title: "Abstain", what: "Take no intervention." },
};
export const ivText = (iv: Intervention) =>
  iv.kind === "none"
    ? "no intervention"
    : `${iv.kind.replace("_", " ")} ${iv.target === null ? "" : iv.target.slice(5)}`.trim();
const STAGE_LABEL: Record<Stage, string> = {
  diagnosis: "1 Diagnosis",
  investigation: "2 Investigation",
  measurement: "3 Measurement",
  confirmation: "4 Confirmation",
  decision: "5 Decision",
};

function KV({ k, v }: { k: string; v: string }) {
  return (
    <div className="kv">
      <span className="k">{k}</span>
      <span className="v">{v}</span>
    </div>
  );
}

export function Stepper({ stage, onStage }: { stage: Stage; onStage: (s: Stage) => void }) {
  return (
    <nav className="stepper" aria-label="Investigation stages">
      {STAGES.map((s) => (
        <button
          key={s}
          type="button"
          aria-current={s === stage ? "step" : undefined}
          onClick={() => onStage(s)}
        >
          {STAGE_LABEL[s]}
        </button>
      ))}
    </nav>
  );
}

type Props = {
  incident: OperatorIncident;
  stage: Stage;
  onStage: (s: Stage) => void;
  choice: ChoiceId | null;
  onChoose: (c: ChoiceId) => void;
  onLock: () => void;
  confirming: boolean;
  setConfirming: (b: boolean) => void;
};

export function StagePanel(p: Props) {
  const { diagnosis: d, investigation: iv, measurement: m, confirmation: c, plan } = p.incident;
  const i = STAGES.indexOf(p.stage);
  const nav = (
    <div className="stage-nav">
      <button type="button" disabled={i === 0} onClick={() => p.onStage(STAGES[i - 1]!)}>
        Back
      </button>
      {i < STAGES.length - 1 && (
        <button type="button" className="primary" onClick={() => p.onStage(STAGES[i + 1]!)}>
          Next: {STAGE_LABEL[STAGES[i + 1]!].slice(2)}
        </button>
      )}
    </div>
  );
  return (
    <section
      key={p.stage}
      className="panel stage stage-body"
      aria-label={`Stage: ${p.stage}`}
      data-visibility="model_output"
    >
      {p.stage === "diagnosis" && (
        <>
          <h2>AI diagnosis</h2>
          <KV k="Status" v={d.status} />
          <p>{d.reason}</p>
          <h4>Hypotheses (class probability)</h4>
          <ol className="hyps">
            {d.hypotheses.map((h) => (
              <li key={h.eventClass}>
                <b>{h.label}</b> — class probability <span className="num">{pct(h.classProbability)}</span>
                <span className="pbar" aria-hidden="true">
                  <i style={{ "--p": h.classProbability } as React.CSSProperties} />
                </span>
                <div className="muted">at {h.locations.map(refLabel).join(", ") || "no location"}</div>
              </li>
            ))}
          </ol>
          <p className="foot">{d.probabilitySemantics}</p>
          <h4>Detector</h4>
          <KV
            k="Alarm"
            v={d.detector.alarm ? `yes, first at ${clock(d.detector.firstAlarm_s ?? 0)}` : "no"}
          />
          <KV k="Alarm episodes" v={String(d.detector.alarmEpisodes)} />
          <KV k="Threshold" v={`${d.detector.threshold} σ`} />
          <p className="foot">Day 1 is the reference period and never alarms. {d.disclaimer}</p>
          <Prov p={d.prov} />
        </>
      )}
      {p.stage === "investigation" && (
        <>
          <h2>Recommended measurement</h2>
          <KV k="Measure at" v={refLabel(iv.recommended)} />
          <p>{iv.explanation}</p>
          <h4>Two leading explanations (pair probability)</h4>
          {iv.pair.map((x) => (
            <KV
              key={x.rank}
              k={`${x.rank}. ${x.description}`}
              v={`pair probability ${pct(x.pairProbability)}`}
            />
          ))}
          <p className="foot">
            Pair probability is renormalised over these two explanations only. It is not the diagnosis class
            probability.
          </p>
          <h4>Candidate gauge locations</h4>
          <table className="outcomes">
            <thead>
              <tr>
                <th>Node</th>
                <th>Separation</th>
                <th>Δ (m)</th>
                <th>P(correct)</th>
              </tr>
            </thead>
            <tbody>
              {iv.candidates.map((x) => (
                <tr key={x.node} className={x.node === iv.recommended ? "chosen" : ""}>
                  <td>{refLabel(x.node)}</td>
                  <td className="num">{x.separation.toFixed(2)} σ</td>
                  <td className="num">{x.difference_m.toFixed(3)}</td>
                  <td className="num">{pct(x.pCorrectSingleReading)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <KV k="Gauge noise" v={fmt(iv.gaugeNoise_m, p.incident.network.units.pressure, 2)} />
          <KV k="Window" v={iv.measurementWindow} />
          <h4>Limitations (Core)</h4>
          <ul className="foot">
            {iv.limitations.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
          <Prov p={iv.prov} />
        </>
      )}
      {p.stage === "measurement" && m === null && (
        <>
          <h2>Simulated measurement</h2>
          <p data-testid="no-measurement">
            No measurement was taken: Core's investigation recommended no gauge for this scenario (
            {iv.explanation || "no explanation given"}).
          </p>
        </>
      )}
      {p.stage === "measurement" && m !== null && (
        <>
          <h2>Simulated measurement</h2>
          <div className="block observed" data-visibility="observed">
            <b>SIMULATED READING — not a field measurement.</b>
            <KV k={`Pressure at ${refLabel(m.node)}`} v={fmt(m.reading_m, "m", 3)} />
            <KV k="Predicted if explanation 1" v={fmt(m.h1_m, "m", 3)} />
            <KV k="Predicted if explanation 2" v={fmt(m.h2_m, "m", 3)} />
            <KV k="z-scores" v={m.zScores.map((z) => z.toFixed(2)).join(", ")} />
            <KV k="Consistent with a hypothesis" v={m.consistent ? "yes" : "no"} />
          </div>
          {m.warning !== null ? (
            <div className="block warn" role="alert" data-testid="measurement-warning">
              <b>Warning:</b> {m.warning}
            </div>
          ) : (
            <p className="muted" data-testid="measurement-warning">
              Core issued no warning for this reading.
            </p>
          )}
          <h4>Posterior over the two leading explanations (pair)</h4>
          {m.posterior.map((x) => (
            <KV key={x.description} k={x.description} v={pct(x.probability)} />
          ))}
          <div className="block" data-testid="measurement-note">
            <b>Note (Core):</b> {m.note}
          </div>
          <Prov p={m.prov} />
        </>
      )}
      {p.stage === "confirmation" && (
        <>
          <h2>Confirmation</h2>
          <KV k="Status" v={c.status} />
          <KV k="Event class" v={c.eventClass ?? "none"} />
          <KV k="Location" v={refLabel(c.location)} />
          <KV k="Alternatives" v={c.alternatives.map(refLabel).join(", ") || "none"} />
          <p>{c.reason}</p>
          <h4>Evidence (Core's text, verbatim)</h4>
          <ul className="evidence">
            {c.evidenceText.map((e) => (
              <li key={e}>
                <code>{e}</code>
              </li>
            ))}
          </ul>
          <p className="statement">{c.label}</p>
          <h4>Core remediation plan</h4>
          <KV k="Recommended" v={`${plan.recommendation.kind} ${refLabel(plan.recommendation.target)}`} />
          <p className="foot">{plan.recommendation.reason}</p>
          <p className="foot">{plan.disclaimer}</p>
          <Prov p={c.prov} />
        </>
      )}
      {p.stage === "decision" && (
        <>
          <h2>Decision</h2>
          <p className="muted">
            Choose one option. After you lock it, it cannot be changed in this session and the facilitator can
            reveal the simulator truth.
          </p>
          <div role="radiogroup" aria-label="Decision">
            {CHOICES.map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={p.choice === k}
                className="choice"
                onClick={() => p.onChoose(k)}
                data-choice={k}
              >
                <b>{CHOICE_TEXT[k].title}</b> — {CHOICE_TEXT[k].what}
                <div className="muted">
                  Simulated intervention: {ivText(p.incident.choices[k].intervention)} · policy{" "}
                  <code>{p.incident.choices[k].policy}</code> · computed by{" "}
                  <code>{p.incident.choices[k].from}</code>
                </div>
              </button>
            ))}
          </div>
          {!p.confirming ? (
            <button
              type="button"
              className="primary"
              disabled={p.choice === null}
              onClick={() => p.setConfirming(true)}
            >
              Lock decision
            </button>
          ) : (
            <div className="block warn">
              <p>
                Lock <b>{CHOICE_TEXT[p.choice!].title}</b>? This cannot be undone in this session.
              </p>
              <button type="button" className="danger" onClick={p.onLock}>
                Confirm lock
              </button>{" "}
              <button type="button" onClick={() => p.setConfirming(false)}>
                Cancel
              </button>
            </div>
          )}
        </>
      )}
      {nav}
    </section>
  );
}
