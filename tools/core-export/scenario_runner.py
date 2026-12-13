"""Runs INSIDE the isolated Core copy (argv[1] = copy/backend), under the copy's own Python. Core is called, never changed.

  scenario  <spec-json>              Core's route chain: run → telemetry → diagnosis → investigation → measure → confirm → plan
  remediate <spec-json> <iv-json>    the chain again, then Core's remediation simulation for ONE approved intervention
                                     (and Core's /verify route when it is the recommended one)
  full      <spec-json>              scenario + verify + remediation for every candidate (library export)
  sim       <json list>              Core's clean hydraulic state for each spec: aquascope.simulation.hydraulic_run, called
                                     exactly as run_scenario calls it (all pipes + pump flow, all junction pressures), and
                                     Core's nominal() model once. run_scenario keeps only the 2 flow meters; nothing else differs.

stdout: one JSON document. stderr: progress lines "STEP <name> <seconds>" (real durations) and Core's own logging.
Remediation series are Core's simulate.run output for 48–96 h, rounded like Core's own /verify series (3 dp; tank 1 dp).
All metrics (metrics.evaluate, TrueNetwork.outcome) are Core's unrounded values.
"""
import json
import math
import os
import re
import sys
import time

copy = os.path.abspath(sys.argv[1])
cmd = sys.argv[2]
spec_in = json.loads(open(sys.argv[3]).read() if sys.argv[2] in ("batch", "sim") else sys.argv[3])
sys.path.insert(0, copy)
T0 = time.perf_counter()


def step(name, t):
    print(f"STEP {name} {time.perf_counter() - t:.2f}", file=sys.stderr, flush=True)
    return time.perf_counter()


from aquascope import config as C  # noqa: E402

assert os.path.abspath(str(C.ROOT)).startswith(copy), f"Core config resolved outside the isolated copy: {C.ROOT}"


def _snapshot():
    """Core's committed data (git-tracked .csv/.json under backend/data): benchmark, training and evaluation files.
    backend/data/scenarios/ is Core's git-ignored run cache, filled by every run (including this exporter), so it is
    not Core's data and is not scanned."""
    import subprocess
    files = subprocess.run(["git", "-C", copy, "ls-files", "data"], capture_output=True, text=True, check=True).stdout.split()
    return {f: open(os.path.join(copy, f), encoding="utf-8", errors="replace").read()
            for f in files if f.endswith((".csv", ".json"))}


DATA = _snapshot()  # Core's data as it was before this process ran anything

import numpy as np  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from aquascope import api  # noqa: E402
from aquascope.remediation import evaluate as EV  # noqa: E402
from aquascope.remediation import config as RC  # noqa: E402
from aquascope.remediation.metrics import evaluate as metrics_evaluate  # noqa: E402
from aquascope.remediation.simulate import Intervention, run  # noqa: E402
from aquascope.simulation import ScenarioSpec, severity_params  # noqa: E402

cl = TestClient(api.app)
t = step("load_core", T0)


def ok(r):
    if r.status_code != 200:
        print(json.dumps({"error": "core_http", "status": r.status_code, "url": str(r.request.url), "detail": r.text[:500]}))
        sys.exit(3)
    return r.json()


def membership(sid, seed):
    hits = {"scenario_id": [], "seed": [], "files_scanned": len(DATA), "scope": "git-tracked backend/data/**/*.csv|json at the pinned commit"}
    for rel, text in sorted(DATA.items()):
        if sid in text:
            hits["scenario_id"].append(rel)
        if rel.endswith(".csv"):
            import csv
            if any(r.get("seed") not in (None, "") and int(float(r["seed"])) == seed for r in csv.DictReader(text.splitlines())):
                hits["seed"].append(rel)
        elif re.search(r'"seed"\s*:\s*%d\b' % seed, text):
            hits["seed"].append(rel)
    return hits


def chain(spec):
    global t
    out = {}
    out["network"] = ok(cl.get("/api/network"))
    run_ = ok(cl.post("/api/scenarios/run", json=spec)); t = step("simulate_72h", t)
    sid = run_["scenario_id"]
    out["run_summary"] = run_
    out["telemetry"] = ok(cl.get(f"/api/telemetry/{sid}"))
    out["diagnosis"] = ok(cl.post(f"/api/diagnosis/{sid}", json={})); t = step("diagnosis", t)
    out["investigation"] = ok(cl.post(f"/api/investigation/{sid}", json={})); t = step("investigation", t)
    node = out["investigation"].get("recommended_node")
    out["measurement"] = ok(cl.post(f"/api/investigation/{sid}/measure", json={"node": node})) if node else None
    t = step("measurement", t)
    out["confirmation"] = ok(cl.post(f"/api/remediation/{sid}/confirm", json={})); t = step("confirmation", t)
    out["plan"] = ok(cl.post(f"/api/remediation/{sid}/plan")); t = step("plan", t)
    out["ground_truth"] = ok(cl.get(f"/api/scenarios/{sid}/ground_truth"))
    out["hidden_state"] = api._get(sid)["hidden_state"]
    out["sid"] = sid
    out["membership"] = membership(sid, run_["spec"]["seed"])
    return out


def rnd(a, dp):
    return [round(float(x), dp) for x in a]


def remediate(spec_resolved, ivs, tn=None):
    """Core remediation simulation per intervention: series (48–96 h), metrics.evaluate, TrueNetwork.outcome."""
    global t
    tn = tn or EV.TrueNetwork(ScenarioSpec(**spec_resolved))
    keep = slice(2 * C.STEPS_PER_DAY, None)
    res = {}
    for iv in ivs:
        key = f"{iv.kind}:{iv.target}"
        applicable, err = True, None
        try:
            w = tn.without if iv.kind == "none" else run(tn.fault, iv, **tn.kw)
        except ValueError as e:
            applicable, err, w = False, str(e), None
        entry = {"intervention": {"kind": iv.kind, "target": iv.target}, "applicable": applicable, "error": err,
                 "outcome": tn.outcome(iv), "outcome_function": "aquascope.remediation.evaluate.TrueNetwork(spec).outcome"}
        if w is not None:
            entry["metrics"] = metrics_evaluate({"with": w, "without": tn.without, "requested": tn.requested})
            entry["metrics_function"] = "aquascope.remediation.metrics.evaluate"
            entry["series"] = {
                "time_h": (w["time"][keep] / 3600).tolist(),
                "pressure_m": {j: rnd(w["pressure"][j][keep], 3) for j in C.JUNCTIONS},
                "flow_L_s": {l: rnd(v[keep], 3) for l, v in w["flow"].items()},
                "leak_flow_L_s": rnd(w["leak_flow"][keep], 3),
                "tank_volume_m3": rnd(w["tank_volume_m3"][keep], 1),
                "closed_links": list(w["closed_links"]),
                "derived_links": [l for l in w["flow"] if l.startswith("leak_pipe_")],
                "pressure_driven": bool(w["pressure_driven"]),
                "source": "aquascope.remediation.simulate.run",
            }
        res[key] = entry
        t = step(f"remediate {key}", t)
    return res


def plain(o):
    if isinstance(o, dict):
        return {str(k): plain(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [plain(v) for v in o]
    if isinstance(o, np.ndarray):
        return [plain(v) for v in o.tolist()]
    if isinstance(o, np.generic):
        return plain(o.item())
    if isinstance(o, float) and not math.isfinite(o):
        return None  # Core's /plan does the same for its -inf sort sentinel
    return o


def candidates(out):
    ivs = {"none:None": Intervention()}
    for r in out["plan"]["ranked"]:
        if r["kind"] in ("isolate_pipe", "restore_valve", "restore_pump"):
            ivs[r["id"]] = Intervention(r["kind"], r["target"])
    naive = EV._naive(out["diagnosis"])
    ivs[f"{naive.kind}:{naive.target}"] = naive
    rec = EV._rec_iv(out["plan"])
    ivs[f"{rec.kind}:{rec.target}"] = rec
    return list(ivs.values()), {"act_now": naive, "investigate": rec, "abstain": Intervention()}


def meta(out):
    import importlib.metadata as md
    return {"api_version": api.app.version, "decision_time_h": RC.DECISION_TIME / 3600, "horizon_h": RC.HORIZON / 3600,
            "severity_params": severity_params(out["run_summary"]["spec"]["event_class"], out["run_summary"]["spec"]["severity"]),
            "runtime": {"python": sys.version.split()[0], **{p: md.version(p) for p in ("numpy", "scikit-learn", "epyt-flow", "fastapi", "pandas")}}}


def do(cmd, spec, ivd=None):
    global t
    t = time.perf_counter()
    t0 = t
    out = chain(spec)
    spec_resolved = out["run_summary"]["spec"]
    if cmd == "remediate":
        iv = Intervention(ivd["kind"], ivd.get("target"))
        rec = EV._rec_iv(out["plan"])
        if (rec.kind, rec.target) == (iv.kind, iv.target):
            out["verification"] = ok(cl.post(f"/api/remediation/{out['sid']}/verify")); t = step("verify", t)
        out["remediation"] = remediate(spec_resolved, [Intervention(), iv] if iv.kind != "none" else [iv])
    elif cmd == "full":
        out["verification"] = ok(cl.post(f"/api/remediation/{out['sid']}/verify")); t = step("verify", t)
        ivs, choices = candidates(out)
        out["choices"] = {k: {"kind": v.kind, "target": v.target} for k, v in choices.items()}
        out["remediation"] = remediate(spec_resolved, ivs)
    elif cmd != "scenario":
        sys.exit(f"unknown command {cmd}")
    out["meta"] = meta(out)
    out["core_s"] = round(time.perf_counter() - t0, 2)
    return plain(out)


if cmd == "capabilities":  # what Core's ScenarioSpec accepts, read from Core itself (argv[3] is ignored)
    from aquascope.simulation import valid_locations
    sys.stdout.write(json.dumps(plain({
        "classes": list(C.CLASSES), "class_family": dict(C.CLASS_FAMILY),
        "valid_locations": {c: valid_locations(c) for c in C.CLASSES},
        "severity_params_at": {c: {"0": severity_params(c, 0.0), "1": severity_params(c, 1.0)} for c in C.CLASSES},
        "ranges": {"severity": [0.0, 1.0], "mismatch": [0.0, 0.3], "pressure_noise": [0.0, 2.0], "seed": [0, 2**31 - 1],
                   "start_time_s": [C.EVENT_START_MIN, C.EVENT_START_MAX], "start_time_step_s": C.REPORT_STEP},
        "mismatch_levels_used_in_benchmark": list(C.MISMATCH_LEVELS),
        "sim_duration_s": C.SIM_DURATION, "report_step_s": C.REPORT_STEP,
        "source": "aquascope.config + aquascope.simulation.valid_locations / severity_params / ScenarioSpec field limits"})))
elif cmd == "sim":  # argv[3] = JSON list of {"key", "spec"}
    from aquascope import simulation as S

    def state(h):
        return {"time_s": [int(x) for x in h["time"]],
                "flow_L_s": {l: rnd(v, 3) for l, v in h["flow"].items()},
                "pressure_m": {n: rnd(v, 3) for n, v in h["pressure"].items()}}

    out = {"nominal": {**state(S.nominal()), "function": "aquascope.simulation.nominal()"}, "scenarios": {}}
    for item in spec_in:
        sp = S.resolve(ScenarioSpec(**item["spec"]))
        params = severity_params(sp.event_class, sp.severity)
        h = S.hydraulic_run(S.hydraulic_events(sp.event_class, sp.location, sp.start_time, params), sp.mismatch,
                            mismatch_seed=sp.seed)
        out["scenarios"][item["key"]] = {**state(h), "spec": sp.model_dump(),
                                         "function": "aquascope.simulation.hydraulic_run(hydraulic_events(spec), "
                                                     "spec.mismatch, mismatch_seed=spec.seed), as in run_scenario"}
        t = step(f"sim {item['key']}", t)
    sys.stdout.write(json.dumps(plain(out), allow_nan=False))
elif cmd == "batch":  # argv[3] = JSON list of {"key", "spec"}; argv[4] = output dir; one "<key>.raw.json" per spec
    for item in spec_in:
        dest = os.path.join(sys.argv[4], item["key"] + ".raw.json")
        if not os.path.exists(dest):
            res = do("full", item["spec"])
            open(dest, "w", encoding="utf-8").write(json.dumps(res, allow_nan=False))
        print(f"DONE {item['key']}", file=sys.stderr, flush=True)
else:
    sys.stdout.write(json.dumps(do(cmd, spec_in, json.loads(sys.argv[4]) if cmd == "remediate" else None), allow_nan=False))
