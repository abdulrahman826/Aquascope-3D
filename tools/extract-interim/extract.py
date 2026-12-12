"""TEMPORARY interim producer of AquaScope scenario packages (Blueprint v0.3.1 §1). Delete when Core ships an exporter.

  py -3.12 -I tools/extract-interim/extract.py init    --package-id ID --label TEXT --core-commit SHA --spec JSON
  py -3.12 -I tools/extract-interim/extract.py export  --inputs private/ID.inputs.json --core-repo PATH --core-python EXE --out DIR
  py -3.12 -I tools/extract-interim/extract.py verify  --package DIR --registry registry/ROOTS.txt

Core is used read-only: `git archive <pinned commit>` into a temp dir, run there with Core's own Python; the original Core
checkout is hashed before and after and the export fails if anything changed. Values are Core's own; nothing is invented.
"""
from __future__ import annotations

import argparse
import copy
import datetime as dt
import io
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from canonical import MAX_FILE_BYTES, Rejected, check_file_set, encode, parse, sha256  # noqa: E402

PRODUCER = {"name": "aquascope-3d/extract-interim", "version": "0.1.0"}
V = "1.0.0"
OPERATOR_FORBIDDEN_KEYS = {"scenario_id", "spec", "ground_truth", "hidden_state", "model_mismatch", "true_fault",
                           "true_class", "true_location", "per_step_event_active", "diagnosis_matched_truth"}
SCENARIO_ID_SHAPE = re.compile(r"[a-z_]+-[0-9a-f]{10}")


# ------------------------------------------------------------------ Core isolation
def core_fingerprint(core: Path) -> dict:
    status = subprocess.run(["git", "-C", str(core), "status", "--porcelain", "--ignored", "backend"],
                            capture_output=True, text=True, check=True).stdout
    hashes = {}
    for sub in ("backend/aquascope", "backend/data"):
        for p in sorted((core / sub).rglob("*")):
            if p.is_file() and "__pycache__" not in p.parts:
                hashes[p.relative_to(core).as_posix()] = sha256(p.read_bytes())
    return {"status": status, "hashes": hashes}


def isolated_copy(core: Path, commit: str, dest: Path) -> None:
    tar = subprocess.run(["git", "-C", str(core), "archive", commit, "backend"], capture_output=True, check=True).stdout
    with tarfile.open(fileobj=io.BytesIO(tar)) as t:
        t.extractall(dest, filter="data")


# ------------------------------------------------------------------ redaction (operator package)
def redact(o):
    """Documented removals only: every 'scenario_id' key (its prefix is the true fault class)."""
    if isinstance(o, dict):
        return {k: redact(v) for k, v in o.items() if k != "scenario_id"}
    if isinstance(o, list):
        return [redact(v) for v in o]
    return o


def assert_no_truth(o, sid: str, where: str = "$") -> None:
    if isinstance(o, dict):
        for k, v in o.items():
            if k in OPERATOR_FORBIDDEN_KEYS:
                raise Rejected(f"truth key {k!r} at {where}")
            assert_no_truth(v, sid, f"{where}/{k}")
    elif isinstance(o, list):
        for i, v in enumerate(o):
            assert_no_truth(v, sid, f"{where}/{i}")
    elif isinstance(o, str) and (sid in o or SCENARIO_ID_SHAPE.fullmatch(o)):
        raise Rejected(f"scenario identifier in operator data at {where}")


# ------------------------------------------------------------------ package construction
def envelope(section, visibility, sources, commit, units, data):
    return {"schema": "aquascope.package.section", "schema_version": V, "section": section, "visibility": visibility,
            "sources": sources, "aquascope_commit": commit, "units": units, "data": data}


def entries(files: dict[str, bytes]):
    return [{"file": f, "sha256": sha256(b), "bytes": len(b)} for f, b in sorted(files.items())]


def cross_check(outcomes: dict, rows: list) -> dict:
    res = {}
    for choice, o in outcomes.items():
        row = next((r for r in rows if r["policy"] == o["policy"]), None)
        if row is None:
            raise Rejected(f"no evaluation row for policy {o['policy']}")
        fields = sorted(k for k in o["outcome"] if k in row)
        # CSV columns that mix bools and floats are read back as the strings "True"/"False"; compare by meaning.
        csv_val = lambda v: {"True": True, "False": False}.get(v, v) if isinstance(v, str) else v  # noqa: E731
        bad = [k for k in fields if csv_val(row[k]) != o["outcome"][k] or
               isinstance(csv_val(row[k]), bool) != isinstance(o["outcome"][k], bool)]
        iv_ok = (row["kind"], row["target"] if row["target"] is not None else None) == \
                (o["intervention"]["kind"], o["intervention"]["target"])
        if bad or not iv_ok:
            raise Rejected(f"{choice}: Core outcome differs from evaluation row on {bad or 'intervention'}")
        res[choice] = {"policy": o["policy"], "matched": True, "compared_fields": fields}
    return res


DEMO_NOTE = ("demonstration scenario: not one of Core's evaluation cases (its scenario id and seed appear in no data file "
             "of this Core commit), so there are no evaluation rows to cross-check against")


def case_status(raw: dict, inputs: dict) -> str:
    """'benchmark' (default; must have evaluation rows) or 'demonstration' (must be absent from all Core data)."""
    purpose = inputs.get("purpose", "benchmark")
    hits = raw["membership"]
    if purpose == "demonstration":
        if raw["evaluation_rows"] or hits["scenario_id"] or hits["seed"]:
            raise Rejected(f"demonstration scenario overlaps Core data: rows={len(raw['evaluation_rows'])} {hits}")
    elif purpose != "benchmark" or not raw["evaluation_rows"]:
        raise Rejected(f"purpose {purpose!r}: a benchmark package needs evaluation rows")
    return purpose


def build(raw: dict, inputs: dict) -> dict[str, dict[str, bytes]]:
    commit, sid = inputs["core_commit"], raw["sid"]
    demo = case_status(raw, inputs) == "demonstration"
    R = lambda n: {"kind": "route", "name": n}  # noqa: E731
    Fn = lambda n: {"kind": "function", "name": n}  # noqa: E731
    diag = copy.deepcopy(raw["diagnosis"])
    diag.pop("latency_ms", None)  # wall-clock timing, not engineering data; omitted so exports are byte-identical
    scen = copy.deepcopy(raw["run_summary"])
    scen.pop("created", None)                       # wall-clock timestamp (same reason)
    scen.get("metadata", {}).pop("runtime_s", None)  # wall-clock duration (same reason)
    op = {
        "network.json": envelope("network", "reference", [R("GET /api/network")], commit, raw["network"]["units"], raw["network"]),
        "observed.json": envelope("observed", "observed", [R("GET /api/telemetry/{id}")], commit,
                                  {"pressure": "m", "flow": "L/s", "time": "s"},
                                  {k: raw["telemetry"][k] for k in ("telemetry", "units", "reference_period_s")}),
        "nominal.json": envelope("nominal", "model_output", [R("GET /api/telemetry/{id}")], commit,
                                 {"pressure": "m", "flow": "L/s"}, {"nominal_model": raw["telemetry"]["nominal_model"]}),
        "decisions.json": envelope("decisions", "model_output",
                                   [R("POST /api/diagnosis/{id}"), R("POST /api/investigation/{id}"),
                                    R("POST /api/remediation/{id}/confirm"), R("POST /api/remediation/{id}/plan"),
                                    Fn("aquascope.remediation.evaluate._naive"), Fn("aquascope.remediation.evaluate._rec_iv")],
                                   commit, {"pressure": "m", "flow": "L/s", "time": "s"},
                                   {"diagnosis": diag, "investigation": raw["investigation"], "confirmation": raw["confirmation"],
                                    "plan": raw["plan"], "choices": raw["choices"]}),
        "measurement.json": envelope("measurement", "observed", [R("POST /api/investigation/{id}/measure")], commit,
                                     {"reading": "m"}, {"measurement": raw["measurement"]}),
    }
    op = {f: redact(v) for f, v in op.items()}
    for f, v in op.items():
        assert_no_truth(v, sid, f)
    rv = {
        "truth.json": envelope("truth", "simulator_truth", [R("POST /api/scenarios/run"), R("GET /api/scenarios/{id}/ground_truth"),
                                                             Fn("aquascope.api._get(id)['hidden_state']")], commit,
                               {"pressure": "m", "time": "s"},
                               {"scenario_id": sid, "scenario": scen, "ground_truth": raw["ground_truth"],
                                "hidden_state": raw["hidden_state"]}),
        "verification.json": envelope("verification", "simulator_truth", [R("POST /api/remediation/{id}/verify")], commit,
                                      {"pressure": "m", "flow": "L/s", "time": "h"}, {"verification": raw["verification"]}),
        "counterfactuals.json": envelope("counterfactuals", "simulator_truth",
                                         [Fn("aquascope.remediation.evaluate.TrueNetwork(spec).outcome(Intervention)")], commit,
                                         {"pressure": "m", "flow": "L/s"},
                                         {"outcomes": raw["outcomes"],
                                          "cross_check": {"status": "not_applicable", "reason": DEMO_NOTE} if demo
                                          else cross_check(raw["outcomes"], raw["evaluation_rows"])}),
        "evaluation.json": envelope("evaluation", "evaluation", [{"kind": "file", "name": raw["evaluation_csv"]}], commit,
                                    {"pressure": "m", "flow": "L/s"},
                                    {"rows": raw["evaluation_rows"], "csv": raw["evaluation_csv"], "csv_sha256": raw["evaluation_csv_sha256"],
                                     **({"case_status": "demonstration_not_evaluation", "note": DEMO_NOTE,
                                         "membership_check": raw["membership"]} if demo else {})}),
    }
    op_b = {f: encode(v) for f, v in op.items()}
    rv_b = {f: encode(v) for f, v in rv.items()}
    for b in [*op_b.values(), *rv_b.values()]:
        if len(b) > MAX_FILE_BYTES:
            raise Rejected("section exceeds size limit")
    pid = inputs["package_id"]
    rp = encode({"schema": "aquascope.package.reveal.core", "schema_version": V, "package_id": pid,
                 "nonce": inputs["nonce"], "sections": entries(rv_b)})
    c = sha256(rp)
    oc = encode({"schema": "aquascope.package.operator.core", "schema_version": V, "package_id": pid,
                 "display_label": inputs["display_label"], "producer": PRODUCER,
                 "source": {"aquascope_commit": commit, "commit_dirty": False, **raw["source"]},
                 "sections": entries(op_b), "reveal_commitment": {"alg": "sha256", "value": c}})
    r_op = sha256(oc)
    link = encode({"schema": "aquascope.package.reveal.link", "schema_version": V, "package_id": pid,
                   "operator_root": r_op, "reveal_commitment": c})
    vol = lambda core: encode({"schema": "aquascope.package.volatile", "schema_version": V, "core_sha256": sha256(core),  # noqa: E731
                               "volatile": {"created_utc": inputs["export_time_utc"]}})
    return {"operator": {**op_b, "manifest.core.json": oc, "manifest.json": vol(oc)},
            "reveal": {**rv_b, "manifest.core.json": rp, "link.json": link, "manifest.json": vol(rp)},
            "_roots": {"operator_root": r_op, "reveal_commitment": c}}


# ------------------------------------------------------------------ verification (same rules as the app)
def read_registry(path: Path) -> dict:
    reg = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.strip() and not line.startswith("#"):
            pid, r_op, c = line.split()
            reg[pid] = {"operator_root": r_op, "reveal_commitment": c}
    return reg


def verify_dir(files: dict[str, bytes], role: str, core_name: str):
    core = parse(files["manifest.core.json"])
    check_file_set(core["sections"], list(files), role)
    for e in core["sections"]:
        b = files[e["file"]]
        if sha256(b) != e["sha256"] or len(b) != e["bytes"]:
            raise Rejected(f"{role}/{e['file']} hash/length mismatch")
        parse(b)
    vol = parse(files["manifest.json"])
    if vol["core_sha256"] != sha256(files["manifest.core.json"]):
        raise Rejected(f"{role}/manifest.json does not point at {core_name}")
    return core


def verify_package(pkg: Path, registry: dict) -> dict:
    op = {p.name: p.read_bytes() for p in (pkg / "operator").iterdir()}
    oc = verify_dir(op, "operator", "operator core")
    r_op = sha256(op["manifest.core.json"])
    reg = registry.get(oc["package_id"])
    if not reg or reg["operator_root"] != r_op or reg["reveal_commitment"] != oc["reveal_commitment"]["value"]:
        raise Rejected("operator root / commitment not in registry")
    for b in op.values():
        assert_no_truth(parse(b), "\0", "operator")  # no truth keys / scenario-id shaped strings
    out = {"package_id": oc["package_id"], "operator_root": r_op, "reveal_commitment": oc["reveal_commitment"]["value"]}
    if (pkg / "reveal").exists():
        rv = {p.name: p.read_bytes() for p in (pkg / "reveal").iterdir()}
        if sha256(rv["manifest.core.json"]) != out["reveal_commitment"]:
            raise Rejected("reveal does not match commitment")
        rp = verify_dir(rv, "reveal", "reveal core")
        link = parse(rv["link.json"])
        if (link["operator_root"], link["reveal_commitment"], link["package_id"], rp["package_id"]) != \
                (r_op, out["reveal_commitment"], out["package_id"], out["package_id"]):
            raise Rejected("reveal link inconsistent")
        out["reveal"] = "verified"
    return out


# ------------------------------------------------------------------ commands
def cmd_init(a):
    p = Path("private") / f"{a.package_id}.inputs.json"
    if p.exists():
        sys.exit(f"{p} exists; refusing to overwrite (its nonce is part of the published commitment)")
    p.parent.mkdir(exist_ok=True)
    inputs = {"package_id": a.package_id, "display_label": a.label, "core_commit": a.core_commit, "spec": json.loads(a.spec),
              **({"purpose": a.purpose} if a.purpose != "benchmark" else {}),
              "nonce": secrets.token_hex(32),
              "export_time_utc": dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")}
    p.write_bytes(encode(inputs))
    print(f"wrote {p} (private: contains the true scenario spec and the nonce)")


def export(inputs: dict, core: Path, core_python: str) -> dict:
    full = subprocess.run(["git", "-C", str(core), "rev-parse", inputs["core_commit"] + "^{commit}"],
                          capture_output=True, text=True, check=True).stdout.strip()
    if full != inputs["core_commit"]:
        raise Rejected(f"inputs core_commit must be a full SHA; resolved {full}")
    before = core_fingerprint(core)
    tmp = Path(tempfile.mkdtemp(prefix="aq3d-core-"))
    try:
        isolated_copy(core, full, tmp)
        env = {**os.environ, "AQUASCOPE_AUDIT_DIR": str(tmp / "audit"), "PYTHONIOENCODING": "utf-8"}
        r = subprocess.run([core_python, "-I", str(Path(__file__).parent / "core_session.py"), str(tmp / "backend"),
                            json.dumps(inputs["spec"])], capture_output=True, cwd=tmp, env=env)
        if r.returncode:
            raise Rejected("Core session failed:\n" + r.stderr.decode("utf-8", "replace")[-3000:])
        raw = json.loads(r.stdout)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    after = core_fingerprint(core)
    if before != after:
        raise Rejected("ORIGINAL CORE CHECKOUT CHANGED during export — aborting")
    out = build(raw, inputs)
    out["_core_unchanged"] = {"files_hashed": len(before["hashes"]), "git_status_identical": True}
    return out


def cmd_export(a):
    inputs = parse(Path(a.inputs).read_bytes())
    out = export(inputs, Path(a.core_repo), a.core_python)
    dest = Path(a.out)
    for role in ("operator", "reveal"):
        d = dest / role
        if d.exists() and any(d.iterdir()) and not a.replace:
            sys.exit(f"{d} is not empty; pass --replace to overwrite this generated package")
        d.mkdir(parents=True, exist_ok=True)
        for old in d.iterdir():
            old.unlink()
        for f, b in out[role].items():
            (d / f).write_bytes(b)
    print(json.dumps({"package": str(dest), **out["_roots"], "core_unchanged": out["_core_unchanged"]}))


def cmd_verify(a):
    print(json.dumps(verify_package(Path(a.package), read_registry(Path(a.registry)))))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    sp = ap.add_subparsers(dest="cmd", required=True)
    i = sp.add_parser("init"); i.add_argument("--package-id", required=True); i.add_argument("--label", required=True)  # noqa: E702
    i.add_argument("--core-commit", required=True); i.add_argument("--spec", required=True)  # noqa: E702
    i.add_argument("--purpose", choices=["benchmark", "demonstration"], default="benchmark")
    e = sp.add_parser("export"); e.add_argument("--inputs", required=True); e.add_argument("--core-repo", required=True)  # noqa: E702
    e.add_argument("--core-python", required=True); e.add_argument("--out", required=True); e.add_argument("--replace", action="store_true")  # noqa: E702
    v = sp.add_parser("verify"); v.add_argument("--package", required=True); v.add_argument("--registry", required=True)  # noqa: E702
    a = ap.parse_args()
    {"init": cmd_init, "export": cmd_export, "verify": cmd_verify}[a.cmd](a)
