"""Independently recompute the submission's headline metrics from per-case evidence (no Core code, no sklearn)
and compare each with Core's published evaluation.json. Usage: py -3.12 -I recompute.py <evidence-dir> <evaluation.json>"""
import json, math, statistics, sys
from pathlib import Path

D, PUB = Path(sys.argv[1]), json.loads(Path(sys.argv[2]).read_text())
CLASSES = PUB["dataset"]["classes"]
cls = json.loads((D / "classification.json").read_text())
prov = json.loads((D / "provenance.json").read_text())
rows = []


def check(name, mine, published, tol=1e-9):
    ok = mine is not None and published is not None and abs(mine - published) <= tol
    rows.append({"metric": name, "recomputed": mine, "published": published, "match": ok})


def macro_f1(y, p):
    f = []
    for c in range(len(CLASSES)):
        tp = sum(1 for a, b in zip(y, p) if a == c and b == c)
        fp = sum(1 for a, b in zip(y, p) if a != c and b == c)
        fn = sum(1 for a, b in zip(y, p) if a == c and b != c)
        pr = tp / (tp + fp) if tp + fp else 0.0
        rc = tp / (tp + fn) if tp + fn else 0.0
        f.append(2 * pr * rc / (pr + rc) if pr + rc else 0.0)
    return sum(f) / len(f)


def ece(P, y, bins=10):
    e = 0.0
    for b in range(bins):
        lo, hi = b / bins, (b + 1) / bins
        m = [i for i, p in enumerate(P) if lo < max(p) <= hi]
        if m:
            acc = sum(1 for i in m if P[i].index(max(P[i])) == y[i]) / len(m)
            e += len(m) / len(P) * abs(acc - sum(max(P[i]) for i in m) / len(m))
    return e


for a in ["physics", "random_forest", "hybrid"]:
    pub = PUB["approaches"][a]["overall"]
    for sub, key in [(None, "overall")] + [(mm, f"mismatch {mm}") for mm in (0.0, 0.05, 0.15)]:
        R = [r for r in cls if sub is None or r["mismatch"] == sub]
        y = [CLASSES.index(r["label"]) for r in R]
        P = [r["probabilities"][a] for r in R]
        pred = [p.index(max(p)) for p in P]
        pb = pub if sub is None else PUB["approaches"][a]["by_mismatch"][str(sub)]
        # 6-decimal rounding of exported probabilities: allow 1e-4 on probability-derived metrics
        check(f"{a} macro-F1 ({key})", macro_f1(y, pred), pb["macro_f1"], 1e-9)
        if sub is None:
            check(f"{a} accuracy", sum(1 for u, v in zip(y, pred) if u == v) / len(y), pb["accuracy"])
            check(f"{a} ECE", ece(P, y), pb["ece"], 1e-4)
            t = prov["thresholds"][a]
            acc = [i for i, p in enumerate(P) if max(p) >= t]
            check(f"{a} coverage at threshold", len(acc) / len(P), pb["coverage_at_threshold"])
            if acc:
                check(f"{a} selective risk", 1 - sum(1 for i in acc if pred[i] == y[i]) / len(acc), pb["selective_risk"])

loc = json.loads((D / "localisation.json").read_text())
for mm in ("all", 0.0, 0.05, 0.15):
    L = [r for r in loc if mm == "all" or r["mismatch"] == mm]
    pb = PUB["localization"]["by_mismatch"][str(mm)]
    check(f"leak localisation top-1 ({mm})", sum(r["ranking"][0] == r["true_pipe"] for r in L) / len(L), pb["top1"])
    check(f"leak localisation top-3 ({mm})", sum(r["true_pipe"] in r["ranking"][:3] for r in L) / len(L), pb["top3"])

inv = json.loads((D / "investigation.json").read_text())
w = [r for r in inv if r.get("correct_recommended") is not None]
pi = PUB["investigation"]
check("investigation: test scenarios", len(inv), pi["n_test_scenarios"])
check("investigation: denominator (recommendation made AND truth in the pair)", len(w), pi["n_with_recommendation_and_truth_in_pair"])
check("investigation: resolved with recommended node", sum(r["correct_recommended"] for r in w) / len(w), pi["accuracy_recommended_node"])
check("investigation: random eligible node", sum(r["correct_random_mean"] for r in w) / len(w), pi["accuracy_random_eligible_node"])
check("investigation: correct before measurement", sum(r["prior_correct"] for r in w) / len(w), pi["accuracy_before_measurement"])

det = json.loads((D / "detection.json").read_text())
pd_ = PUB["detection"]
normal = [r for r in det if r["label"] == "normal"]
events = [r for r in det if r["label"] != "normal"]
fa = [r["n_alarm_episodes"] + (1 if r["alarm"] and r["n_alarm_episodes"] == 0 else 0) for r in normal]
check("false alarms per day", sum(fa) / (2.0 * len(normal)), pd_["false_alarms_per_day"])
ok = [r for r in events if r["first_alarm_time"] is not None and r["first_alarm_time"] >= r["start"]]
check("event detection rate", len(ok) / len(events), pd_["event_detection_rate"])
check("median detection delay (h)", statistics.median([(r["first_alarm_time"] - r["start"]) / 3600 for r in ok]), pd_["median_detection_delay_h"])

out = {"provenance": prov, "rows": rows, "all_match": all(r["match"] for r in rows)}
(D / "recomputed.json").write_bytes(json.dumps(out, indent=2).encode())
for r in rows:
    print(("MATCH   " if r["match"] else "DIFFERS ") + f'{r["metric"]}: {r["recomputed"]!r} vs {r["published"]!r}')
print("ALL MATCH" if out["all_match"] else "SOME DIFFER")
