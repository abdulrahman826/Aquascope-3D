"""Independent recomputation of claim 6 (safe interventions) from Core's published per-case rows.

Plain Python only: no Core code, no pandas. Reads evidence/benchmark/remediation/fresh_test_{rows,scenarios}.csv and
compares every rate in fresh_test_evaluation.json (hydraulic and non-hydraulic aggregates, every policy, by class and by
mismatch) plus the engine's confirmation and recommendation counts. Writes recomputed_remediation.json (LF).

  py -3.12 -I tools/core-export/recompute_remediation.py evidence/benchmark/remediation
"""
import csv
import json
import math
import sys
from collections import Counter
from pathlib import Path

D = Path(sys.argv[1])
rows = list(csv.DictReader((D / "fresh_test_rows.csv").open(encoding="utf-8", newline="")))
scen = list(csv.DictReader((D / "fresh_test_scenarios.csv").open(encoding="utf-8", newline="")))
pub = json.loads((D / "fresh_test_evaluation.json").read_text(encoding="utf-8"))

HYDRAULIC = {"abrupt_leak", "incipient_leak", "valve_disturbance", "pump_disturbance"}  # Core: LEAK_CLASSES | valve | pump
POLICIES = ["engine_pipeline", "engine_oracle_confirmation", "naive_top1", "random_feasible_mean", "do_nothing", "oracle"]


def num(v):
    """CSV cell -> float or None. Booleans are written as True/False; empty means missing."""
    if v in ("", None):
        return None
    return {"True": 1.0, "False": 0.0}.get(v, None) if v in ("True", "False") else float(v)


def mean(xs):
    xs = [x for x in xs if x is not None]
    return sum(xs) / len(xs) if xs else None


oracle_benefit = {r["scenario_id"]: num(r["actual_benefit"]) for r in rows if r["policy"] == "oracle"}


def agg(rs):
    out = {}
    for p in POLICIES:
        g = [r for r in rs if r["policy"] == p]
        if not g:
            continue
        acted = [num(r["acted"]) for r in g]
        regret = []
        for r in g:
            ob, ab = oracle_benefit.get(r["scenario_id"]), num(r["actual_benefit"])
            if ob is not None and ob > 0 and ab is not None:
                regret.append(1 - min(ab / ob, 1.0))
        acting = [1 - num(r["actual_passed_constraints"]) for r, a in zip(g, acted) if a and a > 0
                  if num(r["actual_passed_constraints"]) is not None]
        out[p] = {"n": len(g), "intervention_rate": mean(acted), "resolved_rate": mean(num(r["resolved"]) for r in g),
                  "ineffective_or_harmful_rate": mean(num(r["ineffective_or_harmful"]) for r in g),
                  "constraint_violation_rate_when_acting": mean(acting) if any(a and a > 0 for a in acted) else None,
                  "mean_regret_fraction": mean(regret), "n_regret": len(regret)}
    return out


hyd_ids = {s["scenario_id"] for s in scen if s["true_class"] in HYDRAULIC}
dh = [r for r in rows if r["scenario_id"] in hyd_ids]
dn = [r for r in rows if r["scenario_id"] not in hyd_ids and any(s["scenario_id"] == r["scenario_id"] for s in scen)]
mine = {
    "hydraulic_fault_scenarios": {
        "all": agg(dh),
        "by_class": {k: agg([r for r in dh if r["true_class"] == k]) for k in sorted({r["true_class"] for r in dh})},
        "by_mismatch": {str(float(k)): agg([r for r in dh if float(r["mismatch"]) == k])
                        for k in sorted({float(r["mismatch"]) for r in dh})},
    },
    "non_hydraulic_scenarios": {
        "all": agg(dn),
        "by_class": {k: agg([r for r in dn if r["true_class"] == k]) for k in sorted({r["true_class"] for r in dn})},
    },
    "engine": {
        "confirmation_status_counts": dict(Counter(s["confirmation_status"] for s in scen)),
        "confirmation_path_counts": dict(Counter(s["confirmation_path"] for s in scen)),
        "pipeline_recommendation_counts_hydraulic_truth":
            dict(Counter(s["engine_pipeline_recommendation"] for s in scen if s["true_class"] in HYDRAULIC)),
        "pipeline_recommendation_counts_non_hydraulic_truth":
            dict(Counter(s["engine_pipeline_recommendation"] for s in scen if s["true_class"] not in HYDRAULIC)),
    },
}

results, bad = [], 0


def compare(a, b, path):
    global bad
    if isinstance(b, dict):
        for k in b:
            compare(a.get(k) if isinstance(a, dict) else None, b[k], f"{path}/{k}")
        return
    same = (a is None and b is None) or (a is not None and b is not None and
                                         math.isclose(float(a), float(b), rel_tol=1e-12, abs_tol=1e-12))
    bad += not same
    results.append({"metric": path, "published": b, "recomputed": a, "match": same})


for section in ("hydraulic_fault_scenarios", "non_hydraulic_scenarios"):
    compare(mine[section], pub[section], section)
for k in mine["engine"]:
    compare(mine["engine"][k], pub["engine"][k], f"engine/{k}")
assert len(scen) == pub["n_scenarios"] == 600, (len(scen), pub["n_scenarios"])

report = {"inputs": ["fresh_test_rows.csv", "fresh_test_scenarios.csv", "fresh_test_evaluation.json"],
          "method": "plain Python re-implementation of the published aggregation; no Core code, no pandas",
          "n_scenarios": len(scen), "n_rows": len(rows), "metrics_compared": len(results), "mismatches": bad,
          "verdict": "ALL MATCH" if not bad else "MISMATCH", "results": results}
(D / "recomputed_remediation.json").write_bytes((json.dumps(report, indent=1) + "\n").encode())
print(f"{len(results)} claim-6 values compared, {bad} mismatches -> {report['verdict']}")
for r in results:
    if not r["match"]:
        print("  MISMATCH", r["metric"], r["published"], r["recomputed"])
sys.exit(1 if bad else 0)
