"""Regenerate per-case evaluation evidence by calling AquaScope Core's OWN evaluation functions, unchanged.

Run with the interpreter of an ISOLATED Core copy (never the owner's checkout):
  <core-copy>/backend/.venv/Scripts/python -B tools/core-export/export_evidence.py <core-copy>/backend <out-dir>
Writes per-case rows only. Aggregates are recomputed separately (recompute.py) and compared with Core's
published evaluation.json; nothing here edits, tunes or re-trains anything in Core.
"""
import hashlib, json, subprocess, sys, time
from pathlib import Path

CORE, OUT = Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve()
sys.path.insert(0, str(CORE))

from aquascope import config as C, physics  # noqa: E402
from aquascope import evaluation as E  # noqa: E402
from aquascope.dataset import load  # noqa: E402
from aquascope.models import APPROACHES, bundle, calibrated_probas  # noqa: E402


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    t0 = time.time()
    df = load()
    te = df[df.split == "test"].reset_index(drop=True)
    probs, thr = calibrated_probas(te), bundle()["thresholds"]
    recs = te.to_dict("records")

    classification = [{"scenario_id": r["scenario_id"], "label": r["label"], "mismatch": float(r["mismatch"]),
                       "location": None if str(r["location"]) == "nan" else str(r["location"]),
                       "probabilities": {a: [round(float(x), 6) for x in probs[a][i]] for a in APPROACHES}}
                      for i, r in enumerate(recs)]
    pp = bundle()["physics_params"]
    localisation = [{"scenario_id": r["scenario_id"], "label": r["label"], "mismatch": float(r["mismatch"]),
                     "true_pipe": str(r["location"]),
                     "ranking": [d["location"] for d in physics.diagnose(r, pp)["localization"]["leak"]]}
                    for r in recs if r["label"] in C.LEAK_CLASSES]
    det_thr = json.loads((CORE / "data/artifacts/detector.json").read_text())["threshold"]
    detection = [d[0] | {"scenario_id": r["scenario_id"], "mismatch": float(r["mismatch"])}
                 for r, d in zip(recs, E.detector_eval(te, [det_thr], 6))]
    _, inv_rows = E.investigation_eval(te, 6)
    investigation = [x | {"scenario_id": r["scenario_id"]} for r, x in zip(recs, inv_rows)]
    split = df[["split", "scenario_id", "seed", "label", "location", "mismatch", "severity", "start_time"]].copy()
    split["location"] = split["location"].map(lambda v: None if str(v) == "nan" else str(v))

    core_head = subprocess.run(["git", "-C", str(CORE), "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip()
    core_dirty = subprocess.run(["git", "-C", str(CORE), "status", "--porcelain", "--", "aquascope"],
                                capture_output=True, text=True).stdout.strip() != ""
    files = {"classification.json": classification, "localisation.json": localisation, "detection.json": detection,
             "investigation.json": investigation, "split.json": split.to_dict("records")}
    for name, rows in files.items():
        (OUT / name).write_text(json.dumps(rows, separators=(",", ":"), default=float))
    sha = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
    (OUT / "provenance.json").write_bytes(json.dumps({
        "generator": "aquascope-3d tools/core-export/export_evidence.py",
        "core_commit": core_head, "core_source_modified": core_dirty,
        "core_functions": ["evaluation.calibrated_probas (models)", "physics.diagnose", "evaluation.detector_eval",
                           "evaluation.investigation_eval"],
        "inputs_sha256": {p: sha(CORE / p) for p in ["data/artifacts/dataset.csv", "data/artifacts/models.joblib",
                                                     "data/artifacts/physics_params.json", "data/artifacts/detector.json",
                                                     "data/artifacts/evaluation.json"]},
        "thresholds": thr, "detector_threshold": det_thr, "runtime_s": round(time.time() - t0, 1),
        "outputs_sha256": {n: sha(OUT / n) for n in files}}, indent=2).encode())
    print("wrote", OUT, round(time.time() - t0, 1), "s")


if __name__ == "__main__":
    main()
