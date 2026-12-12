import type { Check } from "../contract/verify";
import type { ChoiceId, OperatorIncident, OutcomeField, Revealed, Series } from "../domain/types";
import { CHOICES } from "../domain/types";
import { Checks } from "../ui/Checks";
import { Prov } from "../ui/Prov";
import { clock, refLabel, yesNo } from "../ui/format";
import { COMMITMENT_STATEMENT } from "./receipt";
import { CHOICE_TEXT, ivText } from "./StagePanel";

const val = (f: OutcomeField) =>
  f.value === null
    ? "not provided"
    : typeof f.value === "boolean"
      ? yesNo(f.value)
      : typeof f.value === "number"
        ? `${Number.isInteger(f.value) ? f.value : f.value.toPrecision(6)}${f.unit && f.unit !== "samples" ? ` ${f.unit}` : ""}`
        : f.value;

/** 0–96 h remediation simulation. Its own axis; never drawn on the 72 h scenario timeline. */
function RemediationChart({ w, wo, label, tIv }: { w: Series; wo: Series; label: string; tIv: number }) {
  const W = 360,
    H = 70,
    all = [...w.v, ...wo.v].filter((v): v is number => v !== null),
    lo = Math.min(...all),
    hi = Math.max(...all),
    tMin = Math.min(...w.t_s, ...wo.t_s),
    tMax = Math.max(...w.t_s, ...wo.t_s),
    x = (t: number) => (((t - tMin) / (tMax - tMin || 1)) * W).toFixed(1);
  const d = (s: Series) =>
    s.v
      .map((v, i) =>
        v === null
          ? ""
          : `${i === 0 || s.v[i - 1] === null ? "M" : "L"}${x(s.t_s[i]!)},${(H - 4 - ((v - lo) / (hi - lo || 1)) * (H - 8)).toFixed(1)}`,
      )
      .join("");
  return (
    <figure className="remchart" data-timeline="remediation_96h">
      <figcaption>
        {label} ({w.unit}) · remediation simulation hours {tMin / 3600}–{tMax / 3600}
      </figcaption>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`${label}, with and without intervention`}
      >
        <line x1={x(tIv * 3600)} x2={x(tIv * 3600)} y1={0} y2={H} className="alarm" />
        <path d={d(wo)} className="ln model" />
        <path d={d(w)} className="ln truthline" />
      </svg>
      <div className="foot">
        <i className="sw truth" /> with intervention <i className="sw model dashed" /> without · vertical
        line: intervention at {tIv} h · range {lo.toFixed(2)}–{hi.toFixed(2)}
      </div>
    </figure>
  );
}

type Props = {
  incident: OperatorIncident;
  revealed: Revealed;
  choice: ChoiceId;
  revealChecks: Check[];
  receipt: { sha256: string; json: string } | null;
  onCreateReceipt: () => void;
  onDownloadReceipt: () => void;
  receiptError: string | null;
};

export function RevealPanel(p: Props) {
  const { truth, verification: v, outcomes } = p.revealed;
  const series = v.series;
  return (
    <section className="panel truth-frame" aria-label="Simulator view" data-visibility="simulator_truth">
      <h2>SIMULATOR VIEW</h2>
      <p className="muted">Simulator truth and simulated outcomes. An operator never has this information.</p>
      <div className="block ok-block" data-testid="commitment-verified">
        <b>Commitment verified.</b> {COMMITMENT_STATEMENT}
      </div>
      <Checks checks={p.revealChecks} title="Reveal verification (L5)" />

      <h4>True fault (simulator)</h4>
      <div data-testid="truth">
        <div className="kv">
          <span className="k">Event</span>
          <span className="v">
            {truth.eventClass} ({truth.family})
          </span>
        </div>
        <div className="kv">
          <span className="k">Location</span>
          <span className="v">{refLabel(truth.location)}</span>
        </div>
        <div className="kv">
          <span className="k">Start</span>
          <span className="v">{truth.start_s === null ? "not provided" : clock(truth.start_s)}</span>
        </div>
        <div className="kv">
          <span className="k">Severity</span>
          <span className="v">{truth.severity}</span>
        </div>
        {Object.entries(truth.physical).map(([k, x]) => (
          <div className="kv" key={k}>
            <span className="k">{k}</span>
            <span className="v">{JSON.stringify(x)}</span>
          </div>
        ))}
        <Prov p={truth.prov} />
      </div>
      <p className="foot">
        Hidden simulator state: junction pressures only (absolute values). Select a junction to see it in the
        inspector. No comparison with a no-fault run is shown (excluded: unresolved Core issue G3).
      </p>

      <h4>Your decision and the three simulated outcomes</h4>
      <div className="table-wrap">
        <table className="outcomes" data-testid="outcomes">
          <thead>
            <tr>
              <th>Outcome field</th>
              {CHOICES.map((k) => (
                <th key={k} className={k === p.choice ? "chosen" : ""} data-choice={k}>
                  {CHOICE_TEXT[k].title}
                  <div className="muted">{ivText(outcomes[k].intervention)}</div>
                  {k === p.choice && <div className="yours">your decision</div>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {outcomes.act_now.fields.map((f, i) => (
              <tr key={f.field}>
                <td>
                  <code>{f.field}</code>
                </td>
                {CHOICES.map((k) => {
                  const g = outcomes[k].fields[i]!;
                  return (
                    <td
                      key={k}
                      className={k === p.choice ? "chosen num" : "num"}
                      title={`${g.prov.section}.json ${g.prov.pointer}`}
                      data-field={`${k}.${g.field}`}
                    >
                      {val(g)}
                    </td>
                  );
                })}
              </tr>
            ))}
            <tr>
              <td>cross-checked vs Core CSV</td>
              {CHOICES.map((k) => (
                <td key={k} className={k === p.choice ? "chosen" : ""}>
                  {yesNo(outcomes[k].crossChecked)}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      <p className="foot">
        source: <code>counterfactuals.json</code>{" "}
        <code>/data/outcomes/&lt;choice&gt;/outcome/&lt;field&gt;</code> ·
        TrueNetwork(spec).outcome(Intervention). Hover a value for its exact pointer.
      </p>

      <h4>Core verification of its recommended action (separate 0–96 h remediation simulation)</h4>
      <div className="kv">
        <span className="k">Action</span>
        <span className="v">{ivText(v.action)}</span>
      </div>
      <div className="kv">
        <span className="k">Verdict</span>
        <span className="v">{v.verdict ?? "not provided"}</span>
      </div>
      <div className="kv">
        <span className="k">Leak stopped</span>
        <span className="v">{yesNo(v.leakStopped)}</span>
      </div>
      <div className="kv">
        <span className="k">Diagnosis matched truth</span>
        <span className="v">{yesNo(v.diagnosisMatchedTruth)}</span>
      </div>
      {series && (
        <>
          <RemediationChart
            w={series.with[2]!}
            wo={series.without[2]!}
            label="Leak flow"
            tIv={series.interventionTime_h}
          />
          <RemediationChart
            w={series.with[0]!}
            wo={series.without[0]!}
            label="Minimum pressure"
            tIv={series.interventionTime_h}
          />
        </>
      )}
      <p className="statement">{v.label}</p>
      <p className="foot">{v.disclaimer}</p>
      <Prov p={v.prov} />

      <h4>Trust Receipt</h4>
      {p.receipt === null ? (
        <button type="button" className="primary" onClick={p.onCreateReceipt}>
          Create Trust Receipt
        </button>
      ) : (
        <div data-testid="receipt">
          <div className="kv">
            <span className="k">SHA-256</span>
            <span className="v" data-testid="receipt-sha">
              {p.receipt.sha256}
            </span>
          </div>
          <button type="button" className="primary big" onClick={p.onDownloadReceipt}>
            Download Trust Receipt
          </button>
          <pre className="receipt" aria-label="Receipt preview">
            {JSON.stringify(JSON.parse(p.receipt.json), null, 2)}
          </pre>
        </div>
      )}
      {p.receiptError && <p className="st-fail">{p.receiptError}</p>}
    </section>
  );
}
