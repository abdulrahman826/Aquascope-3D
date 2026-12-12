"""Plain-assert tests for the interim producer:  py -3.12 -I tools/extract-interim/test_extract.py"""
import shutil, sys, tempfile
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
from canonical import Rejected, check_file_set, check_section_names, encode, parse, sha256  # noqa: E402
from extract import assert_no_truth, case_status, read_registry, redact, verify_package  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
PKG, REG = ROOT / "packages" / "incident-b", read_registry(ROOT / "registry" / "ROOTS.txt")
n = 0
def ok(name):
    global n; n += 1; print("PASS ", name)  # noqa: E702
def rejects(fn, name):
    try:
        fn()
    except Rejected as e:
        return ok(f"{name} -> {e}")
    raise AssertionError(f"FAIL accepted: {name}")

# paths / file sets
check_section_names([{"file": "observed.json"}, {"file": "decisions.json"}]); ok("valid section names")
for bad in ["../x.json", "/etc/x.json", "C:x.json", "a/b.json", "a\\b.json", "X.json", ".h.json", "con.json", "a.txt", "manifest.json", "link.json"]:
    rejects(lambda b=bad: check_section_names([{"file": b}]), f"illegal name {bad!r}")
rejects(lambda: check_section_names([{"file": "a.json"}, {"file": "a.json"}]), "duplicate manifest entry")
E = [{"file": "truth.json"}]
check_file_set(E, ["manifest.core.json", "manifest.json", "link.json", "truth.json"], "reveal"); ok("exact reveal file set")
rejects(lambda: check_file_set(E, ["manifest.core.json", "manifest.json", "link.json", "truth.json", "x.json"], "reveal"), "unexpected file")
rejects(lambda: check_file_set(E, ["manifest.core.json", "manifest.json", "truth.json"], "reveal"), "missing link.json")
rejects(lambda: check_file_set(E, ["manifest.core.json", "manifest.json", "link.json", "truth.json", "truth.json"], "reveal"), "duplicate supplied file")
rejects(lambda: check_file_set(E, ["manifest.core.json", "manifest.json", "link.json", "truth.json"], "operator"), "link.json not allowed in operator")

# redaction
assert redact({"scenario_id": "x", "a": [{"scenario_id": "y", "b": 1}]}) == {"a": [{"b": 1}]}; ok("redact removes every scenario_id key")
rejects(lambda: assert_no_truth({"a": {"ground_truth": {}}}, "abrupt_leak-0123456789"), "truth key in operator data")
rejects(lambda: assert_no_truth({"a": ["see abrupt_leak-0123456789"]}, "abrupt_leak-0123456789"), "scenario id inside a string")
rejects(lambda: assert_no_truth({"a": "pump_disturbance-0123456789"}, "zzz"), "scenario-id-shaped string")

# benchmark vs demonstration packages
NONE = {"scenario_id": [], "seed": [], "files_scanned": 24}
raw = lambda rows, hits=NONE: {"evaluation_rows": rows, "membership": hits}  # noqa: E731
assert case_status(raw([{"policy": "x"}]), {}) == "benchmark"; ok("benchmark package with evaluation rows")
assert case_status(raw([]), {"purpose": "demonstration"}) == "demonstration"; ok("demonstration package absent from Core data")
rejects(lambda: case_status(raw([]), {}), "benchmark package without evaluation rows")
rejects(lambda: case_status(raw([{"policy": "x"}]), {"purpose": "demonstration"}), "demonstration that has evaluation rows")
rejects(lambda: case_status(raw([], {**NONE, "scenario_id": ["data/artifacts/dataset.csv"]}), {"purpose": "demonstration"}),
        "demonstration whose scenario id is in Core data")
rejects(lambda: case_status(raw([], {**NONE, "seed": ["data/remediation/fresh_test_scenarios.csv"]}), {"purpose": "demonstration"}),
        "demonstration whose seed is in Core data")
rejects(lambda: case_status(raw([]), {"purpose": "other"}), "unknown purpose")

# real package + tampering (needs the local, git-ignored reveal)
if not (PKG / "reveal").exists():
    # A clean checkout never has the reveal (git-ignored by design). Report the skip loudly; do not pretend it passed.
    print(f"\n{n} passed; SKIPPED: real-package and tampering tests (packages/incident-b/reveal absent; "
          "supply it or regenerate it with extract.py export, see docs/RUNBOOK.md)")
    sys.exit(0)
assert verify_package(PKG, REG)["reveal"] == "verified"; ok("real incident-b operator+reveal pair verifies")
def tampered(mutate):
    d = Path(tempfile.mkdtemp()) / "p"
    shutil.copytree(PKG, d)
    mutate(d)
    return d
def flip(p):
    b = bytearray(p.read_bytes()); i = b.index(b'"data":') + 10; b[i] = ord("7") if b[i] != ord("7") else ord("8"); p.write_bytes(bytes(b))
rejects(lambda: verify_package(tampered(lambda d: flip(d / "reveal" / "truth.json")), REG), "modified reveal section")
def renonce(d):
    rp = parse((d / "reveal" / "manifest.core.json").read_bytes()); rp["nonce"] = "0" * 64
    (d / "reveal" / "manifest.core.json").write_bytes(encode(rp))
rejects(lambda: verify_package(tampered(renonce), REG), "reveal core re-made with another nonce (mismatched pair)")
def relink(d):
    ln = parse((d / "reveal" / "link.json").read_bytes()); ln["operator_root"] = "f" * 64
    (d / "reveal" / "link.json").write_bytes(encode(ln))
rejects(lambda: verify_package(tampered(relink), REG), "link names another operator root")
rejects(lambda: verify_package(tampered(lambda d: flip(d / "operator" / "observed.json")), REG), "modified operator section")
rejects(lambda: verify_package(tampered(lambda d: (d / "operator" / "extra.json").write_bytes(b"{}")), REG), "unexpected operator file")
rejects(lambda: verify_package(PKG, {"incident-b": {"operator_root": "0" * 64, "reveal_commitment": "0" * 64}}), "registry mismatch")
rejects(lambda: verify_package(PKG, {}), "package not in registry")
# no circular dependency: C is reproducible from reveal content alone (no operator input)
rp = parse((PKG / "reveal" / "manifest.core.json").read_bytes())
assert "operator_root" not in rp and set(rp) == {"schema", "schema_version", "package_id", "nonce", "sections"}
remade = encode({**rp, "sections": [{"file": f.name, "sha256": sha256(f.read_bytes()), "bytes": f.stat().st_size}
                                    for f in sorted((PKG / "reveal").iterdir()) if f.name not in ("manifest.core.json", "manifest.json", "link.json")]})
assert sha256(remade) == REG["incident-b"]["reveal_commitment"]; ok("C recomputed from reveal sections + nonce only")
print(f"\n{n} passed")
