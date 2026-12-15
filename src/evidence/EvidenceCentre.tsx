import { useEffect, useState } from "react";
import ev from "../../evidence/benchmark/core_evaluation.json";
import recomputed from "../../evidence/benchmark/recomputed.json";
import rem from "../../evidence/benchmark/remediation/fresh_test_evaluation.json";
import hyd from "../../evidence/benchmark/hydraulic_model_comparison.json";
import remCheck from "../../evidence/benchmark/remediation/recomputed_remediation.json";
import { FAULTS } from "../lab/faults";

const pc = (x: number, d = 1) => `${(x * 100).toFixed(d)}%`;
type Card = { id: string; title: string; value: string; sub: string; qual: string; src: string };

const rf = ev.approaches.random_forest.overall;
const det = ev.detection;
const inv = ev.investigation;
const loc = ev.localization.by_mismatch;
const eng = rem.hydraulic_fault_scenarios.all.engine_pipeline;
const naive = rem.hydraulic_fault_scenarios.all.naive_top1;
const sel = (recomputed.rows as { metric: string; recomputed: number }[]).reduce<Record<string, number>>(
  (a, r) => ({ ...a, [r.metric]: r.recomputed }),
  {},
);
const resolvedN = Math.round(inv.accuracy_recommended_node * inv.n_with_recommendation_and_truth_in_pair);

export const CARDS: Card[] = [
  {
    id: "classification",
    title: "Fault classification",
    value: `macro-F1 ${rf.macro_f1.toFixed(3)}`,
    sub: `random forest, ${rf.n} held-out test scenarios, 10 classes × 60`,
    qual: "Simulated Net1 only. No confidence intervals. Weakest classes: abrupt vs incipient leak, valve vs sensor drift.",
    src: "core_evaluation.json /approaches/random_forest/overall",
  },
  {
    id: "calibration",
    title: "Calibration",
    value: `ECE ${sel["random_forest ECE"]!.toFixed(3)}`,
    sub: "expected calibration error of the class probability",
    qual: "How well stated probabilities match observed frequencies on the test set; not a guarantee per scenario.",
    src: "recomputed.json · random_forest ECE",
  },
  {
    id: "coverage",
    title: "Coverage and abstention",
    value: `${pc(sel["random_forest coverage at threshold"]!)} confident`,
    sub: `wrong when confident: ${pc(sel["random_forest selective risk"]!)}`,
    qual: "The other ~20% are reported as ambiguous or insufficient evidence instead of a single answer.",
    src: "recomputed.json · coverage at threshold, selective risk",
  },
  {
    id: "localisation",
    title: "Leak localisation",
    value: `top-1 ${pc(loc.all.top1)} · top-3 ${pc(loc.all.top3)}`,
    sub: `${loc.all.n} leak scenarios; at 15% model mismatch top-1 ${pc(loc["0.15"].top1)}`,
    qual: "Pinpointing the exact pipe is weak; the shortlist of three is much more reliable. This is why Core asks for a measurement.",
    src: "core_evaluation.json /localization/by_mismatch",
  },
  {
    id: "measurement",
    title: "Recommended measurement",
    value: `${resolvedN}/${inv.n_with_recommendation_and_truth_in_pair} = ${pc(inv.accuracy_recommended_node)}`,
    sub: `random eligible gauge ${pc(inv.accuracy_random_eligible_node)}; before measuring ${pc(inv.accuracy_before_measurement)}`,
    qual: `Conditional: only the ${inv.n_with_recommendation_and_truth_in_pair} of ${inv.n_test_scenarios} test scenarios where a gauge was recommended AND the truth was one of the two investigated explanations. Not an overall accuracy.`,
    src: "core_evaluation.json /investigation",
  },
  {
    id: "interventions",
    title: "Intervention safety",
    value: `${pc(eng.ineffective_or_harmful_rate, 0)} harmful`,
    sub: `Core's pipeline acts in ${pc(eng.intervention_rate, 0)} of ${eng.n} hydraulic-fault scenarios (resolves ${pc(eng.resolved_rate, 0)})`,
    qual: `Safety comes from caution: acting on the top guess (naive) resolves ${pc(naive.resolved_rate)} but is ineffective or harmful in ${pc(naive.ineffective_or_harmful_rate)}.`,
    src: "remediation/fresh_test_evaluation.json /hydraulic_fault_scenarios/all",
  },
  {
    id: "detection",
    title: "Detection and false alarms",
    value: `${pc(det.event_detection_rate)} detected`,
    sub: `${det.false_alarms_per_day} false alarms per day; median delay ${det.median_detection_delay_h} h`,
    qual: `${pc(det.normal_scenarios_with_any_alarm)} of normal scenarios raise at least one alarm; ${pc(det.alarm_before_event_start)} of events alarm before the fault starts.`,
    src: "core_evaluation.json /detection",
  },
  {
    id: "latency",
    title: "Diagnosis latency",
    value: `p95 ${ev.latency.p95_ms.toFixed(1)} ms`,
    sub: `median ${ev.latency.median_ms.toFixed(1)} ms, n = ${ev.latency.n}`,
    qual: "Warm process on the evaluation machine, end-to-end diagnosis; not a field deployment figure.",
    src: "core_evaluation.json /latency",
  },
];

type CaseRow = { scenario_id: string; label: string; mismatch: number; status: string; recommended: string | null };

function Cases() {
  const [rows, setRows] = useState<CaseRow[] | null>(null);
  const [cls, setCls] = useState("");
  const [status, setStatus] = useState("");
  useEffect(() => {
    void import("../../evidence/benchmark/investigation.json").then((m) => setRows(m.default as CaseRow[]));
  }, []);
  if (!rows) return <p className="muted">Loading 600 cases…</p>;
  const shown = rows.filter((r) => (!cls || r.label === cls) && (!status || r.status === status));
  return (
    <>
      <div className="filters">
        <select aria-label="Filter cases by class" value={cls} onChange={(e) => setCls(e.target.value)}>
          <option value="">All classes</option>
          {ev.dataset.classes.map((c) => (
            <option key={c} value={c}>
              {FAULTS[c]?.label ?? c}
            </option>
          ))}
        </select>
        <select aria-label="Filter cases by status" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All diagnosis statuses</option>
          {[...new Set(rows.map((r) => r.status))].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <span className="muted" data-testid="case-count">
          {shown.length} of {rows.length} test cases
        </span>
      </div>
      <div className="table-scroll short">
        <table className="outcomes">
          <thead>
            <tr>
              <th>Scenario</th>
              <th>True class</th>
              <th>Mismatch</th>
              <th>Core diagnosis status</th>
              <th>Recommended gauge</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.scenario_id}>
                <td>
                  <code>{r.scenario_id}</code>
                </td>
                <td>{r.label}</td>
                <td className="num">{r.mismatch}</td>
                <td>{r.status}</td>
                <td>{r.recommended ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function EvidenceCentre() {
  return (
    <main className="screen evidence" aria-label="Evidence Centre">
      <section className="panel">
        <h1>Evidence Centre</h1>
        <p>
          How well AquaScope Core performed on {ev.dataset.test} held-out test scenarios it never saw in training (
          {ev.dataset.train} train / {ev.dataset.val} validation / {ev.dataset.test} test; {ev.dataset.test_by_mismatch["0.0"]}{" "}
          each at 0%, 5% and 15% model mismatch). Every figure below is read from Core's committed evaluation files at commit
          c569ccc and was independently recomputed from the per-case data.
        </p>
        <p className="block warn">
          <b>Scope:</b> {ev.disclaimer} No field validation, no SCADA data, one network (Net1). {rem.disclaimer}
        </p>
      </section>
      <HydraulicModelNote />
      <section className="cards" aria-label="Headline results">
        {CARDS.map((c) => (
          <article key={c.id} className="panel card" data-testid={`card-${c.id}`}>
            <h2>{c.title}</h2>
            <div className="big num">{c.value}</div>
            <div className="muted">{c.sub}</div>
            <p className="qual">{c.qual}</p>
            <p className="foot">
              source: <code>{c.src}</code>
            </p>
          </article>
        ))}
      </section>
      <section className="panel" aria-label="Per-class results">
        <h2>Per class (random forest, n = 60 each)</h2>
        <table className="outcomes">
          <thead>
            <tr>
              <th>Class</th>
              <th>Precision</th>
              <th>Recall</th>
              <th>F1</th>
              <th>Detection rate</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(rf.per_class).map(([k, v]) => (
              <tr key={k}>
                <td>{FAULTS[k]?.label ?? k}</td>
                <td className="num">{v.precision.toFixed(3)}</td>
                <td className="num">{v.recall.toFixed(3)}</td>
                <td className="num">{v.f1.toFixed(3)}</td>
                <td className="num">
                  {(det.per_class as Record<string, { detection_rate: number }>)[k]
                    ? pc((det.per_class as Record<string, { detection_rate: number }>)[k]!.detection_rate)
                    : "— (normal)"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="panel" aria-label="Integrity">
        <h2>Integrity of these numbers</h2>
        <ul>
          <li data-testid="recompute">
            Classification, localisation, measurement and detection: {recomputed.rows.length} published metrics recomputed
            from the per-case files, all match: <b>{String(recomputed.all_match)}</b>.
          </li>
          <li>
            Interventions: {remCheck.n_scenarios} scenarios, {remCheck.metrics_compared} values recomputed from{" "}
            {remCheck.n_rows} per-case rows, {remCheck.mismatches} mismatches (<b>{remCheck.verdict}</b>).
          </li>
          <li>The Operator Exercise incident is a separate demonstration scenario and appears in none of these files.</li>
        </ul>
      </section>
      <section className="panel" aria-label="Limitations">
        <h2>Limitations</h2>
        <ul>
          <li>Simulated EPANET Net1 only (9 junctions, 1 pump, 1 tank, 1 reservoir); one network; no real utility data.</li>
          <li>Six sensors (4 pressure, 2 flow). Faults are single and drawn from 10 simulated classes.</li>
          <li>Exact leak pipe (top-1) is right {pc(loc.all.top1)} of the time; Core relies on a follow-up measurement.</li>
          <li>The 98.5% measurement figure is conditional on {inv.n_with_recommendation_and_truth_in_pair} of {inv.n_test_scenarios} cases.</li>
          <li>0% harmful interventions comes with acting in only {pc(eng.intervention_rate, 0)} of hydraulic faults.</li>
          <li>Interventions are idealised model operations (instant, complete pipe isolation); Net1 has no modelled valves.</li>
        </ul>
      </section>
      <section className="panel" aria-label="Individual cases">
        <h2>Individual test cases</h2>
        <Cases />
      </section>
    </main>
  );
}

const p1 = (x: number) => `${(x * 100).toFixed(1)}%`;
const f3 = (x: number) => x.toFixed(3);

/** The published figures above were produced with AquaScope Main's legacy hydraulic model, whose leak placement
 * doubled the leaking pipe's length. Main re-evaluated the same frozen models under the corrected model; both are
 * shown, from Main's own summary file (with source hashes), never adjusted here. */
function HydraulicModelNote() {
  const a = hyd.legacy_hyd1,
    b = hyd.corrected_hyd2;
  const rows: [string, string, string][] = [
    ["Classification macro-F1 (random forest)", f3(a.rf_macro_f1), f3(b.rf_macro_f1)],
    ["Calibration ECE", f3(a.rf_ece), f3(b.rf_ece)],
    ["Leak localisation top-1 / top-3 (n = 120)", `${p1(a.localisation_top1)} / ${p1(a.localisation_top3)}`, `${p1(b.localisation_top1)} / ${p1(b.localisation_top3)}`],
    ["Event detection rate", p1(a.event_detection_rate), p1(b.event_detection_rate)],
    ["False alarms per day", String(a.false_alarms_per_day), String(b.false_alarms_per_day)],
    [
      "Gated pipeline: ineffective or harmful (n = 240 hydraulic faults)",
      p1(a.pipeline_ineffective_or_harmful_rate),
      p1(b.pipeline_ineffective_or_harmful_rate),
    ],
    ["Gated pipeline: acts / resolves", `${p1(a.pipeline_intervention_rate)} / ${p1(a.pipeline_resolved_rate)}`, `${p1(b.pipeline_intervention_rate)} / ${p1(b.pipeline_resolved_rate)}`],
    ["Act-at-once baseline: ineffective or harmful", p1(a.naive_ineffective_or_harmful_rate), p1(b.naive_ineffective_or_harmful_rate)],
    ["Investigation confirmations correct", `${a.confirmations_correct}/${a.confirmations_n}`, `${b.confirmations_correct}/${b.confirmations_n}`],
  ];
  return (
    <section className="panel block warn" aria-label="Hydraulic model" data-testid="hydraulic-model-note">
      <h2>Which hydraulic model these figures come from</h2>
      <p>
        The figures below were published with Main's legacy hydraulic model <code>aquascope-hyd-1</code>. In it, placing
        a leak doubled the leaking pipe's length, so leak scenarios differed from the normal network even before the
        leak started. Main now simulates with the corrected model <code>aquascope-hyd-2</code> and re-evaluated the same
        frozen models and policies on it. The re-evaluation has an honest regression: the gated pipeline is ineffective or
        harmful in <b>{p1(b.pipeline_ineffective_or_harmful_rate)}</b> of hydraulic faults instead of 0%.
      </p>
      <table className="outcomes">
        <thead>
          <tr>
            <th />
            <th>Published (hyd-1)</th>
            <th>Corrected model (hyd-2)</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([k, x, y]) => (
            <tr key={k}>
              <td>{k}</td>
              <td className="num">{x}</td>
              <td className="num">{y}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="foot">
        Wrong leak confirmations under the corrected model:{" "}
        {hyd.corrected_wrong_leak_confirmations
          .map((w) => `${w.n} × leak on pipe ${w.true_leak_pipe} confirmed at ${w.confirmed_location}`)
          .join("; ")}
        . The confirmation policy, re-selected on the validation split by the same pre-registered rule, is unchanged.
        Source: Main <code>backend/data/benchmarks/hydraulic_model_comparison.json</code>.
      </p>
    </section>
  );
}
