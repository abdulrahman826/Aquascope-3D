# AquaScope Scenario Package Contract — v1.0 draft 2 (for Core review; matches Blueprint v0.3.1 and the P1 implementation)

**From:** AquaScope 3D (consumer) **To:** AquaScope Core (producer) **Status:** awaiting Core developer's acceptance
**Based on:** Core `c569ccc` (routes and functions inspected read-only; no Core changes made or required to read this)

## 1. Purpose and ownership

Core produces versioned, self-contained scenario packages. AquaScope 3D only imports, validates and visualises them; it never writes to Core. Until Core ships an exporter, AquaScope 3D may use a temporary extraction tool against a pinned Core commit that emits **exactly this format** (`producer: "aquascope-3d/extract-interim"`). It is retired once a Core-produced package passes AquaScope 3D's checks.

## 2. Layout

Each scenario produces two folders, delivered separately:

```
<package_id>/operator/  manifest.core.json  manifest.json  <sections>.json      ← shipped with the app
<package_id>/reveal/    manifest.core.json  manifest.json  link.json  <sections>.json   ← handed to the facilitator only
```

**Filenames:** `^[a-z0-9][a-z0-9_-]{0,62}\.json$`, flat (no subfolders). No duplicates, and no reserved names (`manifest.core.json`, `manifest.json`, `link.json`) used as sections. A folder may contain **only** the listed files.

## 3. Serialization (mandatory)

**All files use the AquaScope Canonical JSON Profile**, based on RFC 8785 (JCS) but stricter. It is not a claim of unrestricted RFC 8785 compliance.

- UTF-8, no BOM, **no whitespace, no trailing newline**.
- Object keys: printable ASCII, sorted bytewise, no duplicates.
- Strings: escape only `"`, `\` and U+0000–U+001F (`\b \f \n \r \t`, otherwise `\u00xx` lowercase); everything else literal UTF-8; no lone surrogates.
- Numbers: ECMAScript `JSON.stringify` form (shortest round-trip, e.g. `1e-7`, `0.00001`, `4.595538448216504`). `-0` becomes `0`. **Every number, integer or not, must have magnitude ≤ 2^53−1** (JavaScript cannot tell integers and floats apart). **No NaN/Infinity.** A missing value is `null`, **never 0**.

Reference encoder and verifier available. Cross-checked between Python and Node.js on 45,016 numbers (incl. boundaries), 3,000 random documents and 22 malformed inputs (duplicate keys, out-of-range numbers, non-canonical escapes, BOM, whitespace…).

**Git:** commit packages with `.gitattributes` `packages/** -text`, so no line-ending or BOM conversion can happen.

## 4. Integrity construction (mandatory, order matters)

1. Each section: `sha256(bytes)`.
2. `reveal/manifest.core.json` = canonical `{schema:"aquascope.package.reveal.core", schema_version, package_id, nonce, sections:[{file,sha256,bytes}] sorted by file}`. **C = sha256(these bytes).** Built without any operator input.
3. `operator/manifest.core.json` = canonical `{schema:"aquascope.package.operator.core", schema_version, package_id, producer, source, sections:[…], reveal_commitment:{alg:"sha256", value:C}}`. **R_op = sha256(these bytes).**
4. `reveal/link.json` = canonical `{schema:"aquascope.package.reveal.link", schema_version, package_id, operator_root:R_op, reveal_commitment:C}`.
5. `manifest.json` (both folders) = `{core_sha256, volatile:{…}}`. Only these documented volatile fields are outside the hashes: `created_utc`, `diagnosis_latency_ms`, `runtime_s`.

**Nonce:** 32 random bytes, hex, created once per package and kept with the export inputs, so re-exports are byte-identical. **The nonce is not encryption.** It only prevents guessing the truth from C. Anyone who obtains the reveal files can read them.

## 5. `source` block (mandatory)

`aquascope_commit` (full SHA), `commit_dirty:false`, `api_version` (currently the fixed `"0.1.0"`), `openapi_sha256`, `artifact_sha256` {models.joblib, selection.json, physics_params.json, Net1.inp}, `runtime` {python, numpy, scikit-learn, epyt-flow, fastapi}, and the scenario `spec` **in reveal only**.

## 6. Section envelope (every section, mandatory)

`{section, schema, schema_version, visibility, source:{kind:"route"|"function", name, aquascope_commit}, units:{…}, data:{…}}`, where `visibility` ∈ `observed | model_output | simulator_truth | evaluation`.

## 7. Sections

### Operator package. Must contain **no** simulator truth

| Section         | Mandatory content (from current Core)                                                                                                                                                                                                                                                          | Optional                                          |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| `network`       | `/api/network` as-is (nodes, links, sensors, units). IDs are namespaced by consumers (`node:9` ≠ `link:9`)                                                                                                                                                                                     | —                                                 |
| `observed`      | `/api/telemetry/{id}`: `time` (s, 1800 s step, 145 samples), 4 pressure (m) + 2 flow (L/s) series, `nominal_model`; detector `{score[144], threshold, alarm, first_alarm_time, n_alarm_episodes}`. **`score[i]` ↔ `time[i]` for i = 0…143**; the 72 h sample is unscored; day 1 is unmonitored | —                                                 |
| `decisions`     | `/api/diagnosis` (without `latency_ms`); `/api/investigation`; `/api/investigation/{id}/measure` incl. `warning` (null unless the reading is >3σ from both predictions) and `note`; `/api/remediation/{id}/confirm`; `/api/remediation/{id}/plan`                                              | `/api/investigation/{id}/v2`, marked EXPERIMENTAL |
| `interrogation` | Question → JSON-pointer index (may be authored by AquaScope 3D)                                                                                                                                                                                                                                | —                                                 |

**Forbidden in operator data:** `scenario_id` (it starts with the true fault type), the spec's `event_class`/`location`/`severity`/`start_time`/`seed`, `model_mismatch`, `ground_truth`, `hidden_state`, and `scenario_run`/verification audit records.

### Reveal package

| Section           | Mandatory                                                                                                                                                                                                                                                         | Optional                                                                                                     |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `truth`           | `scenario_id`, spec, `/api/scenarios/{id}/ground_truth`, `hidden_state.pressure` (**9 junctions only**, 145 samples, m, clean)                                                                                                                                    | —                                                                                                            |
| `verification`    | `/api/remediation/{id}/verify` output incl. `series` with/without                                                                                                                                                                                                 | —                                                                                                            |
| `counterfactuals` | For act-now / investigate / abstain: the action, plus `remediation.evaluate.TrueNetwork(spec).outcome(Intervention)`, i.e. Core's own metric. Verified identical to `fresh_test_rows.csv` for the primary scenario (e.g. act-now leak flow 4.595538448216504 L/s) | Full `simulate_intervention` series (0–96 h, includes all pipe flows), labelled as the remediation simulator |
| `evaluation`      | Matching rows from `fresh_test_rows.csv` / `investigation_v2_*_rows.csv`, plus aggregate rates with CIs                                                                                                                                                           | —                                                                                                            |
| `audit`           | `scenario_run` and verification audit records                                                                                                                                                                                                                     | —                                                                                                            |

## 8. What Core cannot currently provide (requests, none blocking the first slice)

| #   | Gap                                                                                                                                                                                                                                                                                                                                                                                              | Effect on AquaScope 3D                                                                  |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| G1  | **Any package exporter.** Packages come from the interim tool                                                                                                                                                                                                                                                                                                                                    | Temporary                                                                               |
| G2  | **The K-way posterior as a structured field.** It exists only as text in `confirm.evidence`                                                                                                                                                                                                                                                                                                      | The gate explainer shows the text and does not parse numbers                            |
| G3  | **UNRESOLVED Core engineering issue: no valid no-fault twin.** Inserting the leak node changes pressures **before** the leak starts: up to 2.42 m at sensor 31 (pipe 121, mismatch 0, leak node never active), ~10 m at sensor 11 (pipe 10). Core docs state ≤ 0.01 m. Root cause unknown. **Whether this affects diagnosis has NOT been established.** We ask the Core developer to investigate | Twin comparison **excluded**. Pre-fault differences are never presented as leak effects |
| G4  | Pipe flows in the scenario simulation (only 2 flow sensors; full flows exist only in the remediation simulator)                                                                                                                                                                                                                                                                                  | No flow animation in the scenario timeline                                              |
| G5  | Tank/reservoir pressures in `hidden_state`                                                                                                                                                                                                                                                                                                                                                       | Shown as not available                                                                  |
| G6  | A read-only route returning **stored** results (every POST appends audit records and server-memory state)                                                                                                                                                                                                                                                                                        | Live mode deferred                                                                      |
| G7  | API version changes (`0.1.0` is fixed)                                                                                                                                                                                                                                                                                                                                                           | AquaScope 3D fingerprints `/openapi.json` instead                                       |
| G8  | Producer signatures                                                                                                                                                                                                                                                                                                                                                                              | Integrity only, never authenticity                                                      |

## 9. Versioning and change process

- `schema_version` is semver and independent of the API version.
- Consumers **refuse an unknown major version**, and accept a newer minor version while ignoring fields they don't know.
- Any change to field meaning, units or truth classification requires a **major** bump, a sample package and a note.
- Each accepted Core commit is recorded in AquaScope 3D's `INTEGRATION_COMPATIBILITY.md`.

## 10. Acceptance

Core developer: ☐ accept as written ☐ accept with changes (listed) ☐ reject — name, date, Core commit reviewed.

## 11. Changes in draft 2 (made while implementing P1; none requires anything new from Core)

- **Sections as implemented.** Operator: `network`, `observed` (telemetry only), `nominal` (Core's nominal model, `model_output`),
  `decisions` (diagnosis incl. detector, investigation, confirmation, plan, and the three choices), `measurement`.
  Reveal: `truth`, `verification`, `counterfactuals`, `evaluation`. JSON Schemas in `schemas/`.
- **Detector** stays inside Core's diagnosis payload (`decisions`), visibility `model_output` (draft 1 listed it under `observed`).
- **`interrogation`** removed from the contract (it is AquaScope 3D-authored, not Core data).
- **`audit` omitted** from the interim reveal package: Core audit records carry wall-clock timestamps that break byte-identical
  re-export. Open question for Core (G9): provide a deterministic audit extract, or keep audit out of packages.
- **Envelope:** `sources: [{kind: route|function|file, name}]` (a section may combine several routes) and top-level
  `aquascope_commit`; visibility adds `reference` (static network data known to the operator).
- **Omitted wall-clock fields** (not engineering data): `diagnosis.latency_ms`, `scenario.created`, `scenario.metadata.runtime_s`.
  `manifest.json` volatile block therefore holds only `created_utc` (fixed at `init`), so whole packages are byte-identical.
- **Choices** (operator-visible, computed by Core functions on operator data only): `act_now` = `evaluate._naive(diagnosis)`
  (policy `naive_top1`), `investigate` = `evaluate._rec_iv(plan)` (`engine_pipeline`), `abstain` = `Intervention()` (`do_nothing`).
- **Counterfactuals** = `TrueNetwork(spec).outcome(intervention)` per choice, cross-checked field-by-field against
  `fresh_test_rows.csv` (CSV booleans in mixed-type columns are read as the strings `"True"/"False"` and compared by meaning).
