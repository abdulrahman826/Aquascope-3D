"""Runs INSIDE an isolated copy of Core (argv[1] = copy/backend) under Core's own Python environment.
Collects raw Core outputs for one scenario. Writes nothing except to the temp audit dir given by the caller.
Output: one JSON document on stdout (Python json; floats are repr round-trip exact)."""
import hashlib, importlib.metadata as md, json, math, os, sys

copy = os.path.abspath(sys.argv[1])
spec_in = json.loads(sys.argv[2])
sys.path.insert(0, copy)
from aquascope import config as C  # noqa: E402

assert os.path.abspath(str(C.ROOT)).startswith(copy), f"Core config resolved outside the isolated copy: {C.ROOT}"
from fastapi.testclient import TestClient  # noqa: E402
from aquascope import api  # noqa: E402
from aquascope.remediation import evaluate as EV  # noqa: E402
from aquascope.remediation.simulate import Intervention  # noqa: E402
from aquascope.simulation import ScenarioSpec  # noqa: E402
import pandas as pd  # noqa: E402

cl = TestClient(api.app)


def _snapshot():
    snap = {}
    for root, _, files in os.walk(os.path.join(copy, "data")):
        for f in files:
            if f.endswith((".csv", ".json")):
                path = os.path.join(root, f)
                snap[os.path.relpath(path, copy).replace("\\", "/")] = open(path, encoding="utf-8", errors="replace").read()
    return snap


DATA_BEFORE_RUN = _snapshot()


def ok(r):
    assert r.status_code == 200, (r.request.url, r.status_code, r.text[:300])
    return r.json()


network = ok(cl.get("/api/network"))
run = ok(cl.post("/api/scenarios/run", json=spec_in))
sid = run["scenario_id"]
telemetry = ok(cl.get(f"/api/telemetry/{sid}"))
diagnosis = ok(cl.post(f"/api/diagnosis/{sid}", json={}))
investigation = ok(cl.post(f"/api/investigation/{sid}", json={}))
measurement = ok(cl.post(f"/api/investigation/{sid}/measure", json={"node": investigation["recommended_node"]}))
confirmation = ok(cl.post(f"/api/remediation/{sid}/confirm", json={}))
plan = ok(cl.post(f"/api/remediation/{sid}/plan"))
verification = ok(cl.post(f"/api/remediation/{sid}/verify"))
ground_truth = ok(cl.get(f"/api/scenarios/{sid}/ground_truth"))
hidden_state = api._get(sid)["hidden_state"]


def iv_dict(iv):
    return {"kind": iv.kind, "target": iv.target}


spec = ScenarioSpec(**run["spec"])
tn = EV.TrueNetwork(spec)
choices = {
    "act_now": {"policy": "naive_top1", "function": "aquascope.remediation.evaluate._naive(diagnosis)", "iv": EV._naive(diagnosis)},
    "investigate": {"policy": "engine_pipeline", "function": "aquascope.remediation.evaluate._rec_iv(plan)", "iv": EV._rec_iv(plan)},
    "abstain": {"policy": "do_nothing", "function": "Intervention()", "iv": Intervention()},
}
outcomes = {k: {"policy": v["policy"], "intervention_from": v["function"], "intervention": iv_dict(v["iv"]),
                "outcome": tn.outcome(v["iv"])} for k, v in choices.items()}

csv_path = os.path.join(copy, "data", "remediation", "fresh_test_rows.csv")
rows = []
if os.path.exists(csv_path):
    df = pd.read_csv(csv_path)
    df = df[df.scenario_id == sid]
    rows = [{k: (None if isinstance(v, float) and math.isnan(v) else (v.item() if hasattr(v, "item") else v))
             for k, v in r.items()} for r in df.to_dict("records")]
    csv_sha = hashlib.sha256(open(csv_path, "rb").read()).hexdigest()
else:
    csv_sha = None


def art(rel):
    p = os.path.join(copy, rel)
    return hashlib.sha256(open(p, "rb").read()).hexdigest() if os.path.exists(p) else None


artifacts = {}
for root, _, files in os.walk(os.path.join(copy, "data")):
    for f in files:
        if f.endswith((".joblib", ".inp")) or f in ("selection.json", "physics_params.json"):
            rel = os.path.relpath(os.path.join(root, f), copy).replace("\\", "/")
            artifacts[rel] = art(rel)



def membership(sid, seed):
    """Every data file of this Core commit (as it was before this session ran anything) that mentions the scenario id, or this seed in a seed column/field."""
    import csv, re
    hits = {"scenario_id": [], "seed": [], "files_scanned": len(DATA_BEFORE_RUN)}
    for rel, text in sorted(DATA_BEFORE_RUN.items()):
        if sid in text:
            hits["scenario_id"].append(rel)
        if rel.endswith(".csv"):
            rows = csv.DictReader(text.splitlines())
            if any(r.get("seed") not in (None, "") and int(float(r["seed"])) == seed for r in rows):
                hits["seed"].append(rel)
        elif re.search(r'"seed"\s*:\s*%d\b' % seed, text):
            hits["seed"].append(rel)
    return hits


openapi = cl.get("/openapi.json")
out = {
    "sid": sid, "network": network, "run_summary": run, "telemetry": telemetry, "diagnosis": diagnosis,
    "investigation": investigation, "measurement": measurement, "confirmation": confirmation, "plan": plan,
    "verification": verification, "ground_truth": ground_truth, "hidden_state": hidden_state,
    "choices": {k: {"policy": v["policy"], "intervention_from": v["function"], "intervention": iv_dict(v["iv"])} for k, v in choices.items()},
    "outcomes": outcomes, "evaluation_rows": rows, "membership": membership(sid, spec.seed), "evaluation_csv": "data/remediation/fresh_test_rows.csv", "evaluation_csv_sha256": csv_sha,
    "source": {"api_version": api.app.version, "openapi_sha256": hashlib.sha256(openapi.content).hexdigest(),
               "artifact_sha256": dict(sorted(artifacts.items())),
               "runtime": {"python": sys.version.split()[0], **{p: md.version(p) for p in ("numpy", "scikit-learn", "epyt-flow", "fastapi", "pandas")}}},
}


def plain(o):
    import numpy as np
    if isinstance(o, dict):
        return {str(k): plain(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [plain(v) for v in o]
    if isinstance(o, np.ndarray):
        return [plain(v) for v in o.tolist()]
    if isinstance(o, np.generic):
        return plain(o.item())
    if isinstance(o, float) and not math.isfinite(o):
        raise ValueError("non-finite float in Core output; refusing to coerce")
    return o


sys.stdout.write(json.dumps(plain(out), allow_nan=False))
