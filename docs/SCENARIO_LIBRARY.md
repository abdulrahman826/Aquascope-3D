# Scenario Library

98 demonstration scenarios, every one produced by AquaScope Core c569ccc in the isolated copy
(`C:/Users/rehan/aquascope-core-copy`). Nothing in them is computed by AquaScope 3D.

## How a scenario is generated

`tools/core-export/scenario_runner.py` runs inside the Core copy with its own Python and calls Core's own routes in
order: `POST /api/scenarios/run` → `GET /api/telemetry/{id}` → `POST /api/diagnosis/{id}` →
`POST /api/investigation/{id}` → `POST /api/investigation/{id}/measure` (only when Core recommends a gauge) →
`POST /api/remediation/{id}/confirm` → `POST /api/remediation/{id}/plan` → `POST /api/remediation/{id}/verify`.
Then, for every candidate in Core's ranked plan plus Core's two evaluation policies (`_naive`, `_rec_iv`) and no action,
it runs Core's remediation simulation (`remediation.simulate.run`, 0–96 h, pressure-driven), Core's
`metrics.evaluate` and `evaluate.TrueNetwork(spec).outcome`. Results are shown to the operator only after an approval.

`tools/core-export/build_library.py` assembles one canonical JSON document per scenario with the same section envelopes
as the exercise package (network, observed, nominal, decisions, measurement, truth, verification, counterfactuals) plus
a `remediation` section (`schemas/sections/remediation.schema.json`), and a manifest with each file's SHA-256. The
manifest's SHA-256 is embedded in the build (`library/ROOT.txt`); the app refuses any other manifest and any file whose
bytes differ.

Rounding: remediation series (48–96 h window) are rounded like Core's own `/verify` series (3 dp; tank volume 1 dp).
All metrics and outcomes are Core's unrounded values.

## Grid

Seeds 8,000,001 upward (the exercise uses 7,000,001+, live runs 9,000,000+). Model mismatch 0.05 unless stated.

| Fault                                     | Locations              | Severities            |
| ----------------------------------------- | ---------------------- | --------------------- |
| Abrupt leak                               | all 11 leak pipes      | 0.2, 0.5, 0.8         |
| Growing leak                              | 11, 22, 112, 122       | 0.5                   |
| Sensor bias / drift / noise / stuck       | sensors 11, 13, 22, 31 | 0.5                   |
| Pump slowdown                             | pump 9                 | 0.2, 0.5, 0.8         |
| Demand surge                              | 8 demand junctions     | 0.2, 0.8              |
| Pipe throttling (valve stand-in)          | 7 valve pipes          | 0.2, 0.8              |
| Normal operation                          | —                      | — (×2)                |
| Difficult band: 9 faint faults + 1 normal | various                | 0.02 at mismatch 0.15 |

Categories (from Core's own outputs, first match): normal → abstention (diagnosis or confirmation
INSUFFICIENT_EVIDENCE) → ambiguous (AMBIGUOUS_DIAGNOSIS) → difficult (faint band) → straightforward. Current counts:
69 straightforward, 14 abstention, 7 difficult, 5 ambiguous, 3 normal.

## Validation

- Membership: each scenario's id and seed are searched for in every git-tracked data file of Core
  (`backend/data/**/*.csv|json`, 24 files) before the run; no scenario overlaps Core's training, validation or test data.
  `backend/data/scenarios/` is Core's git-ignored run cache and is not Core's data.
- `tests/unit/library.test.ts` loads every scenario with the app's own loader (hash, canonical JSON, section schemas,
  reference resolution, 145 samples / 144 detector scores, 96 h series axes, derived leak links kept apart).
- `tests/unit/evidence-guard.test.ts` checks the exercise's scenario id, nonce and seed appear in no library file.

## Known Core behaviours surfaced, not hidden

- At INSUFFICIENT_EVIDENCE Core's plan ranks no actions; the UI says so and offers only Core's two evaluation policies.
- For sensor faults Core's `resolved` is null (no hydraulic effect to resolve); the UI shows "Verification
  unavailable" with Core's `ineffective_or_harmful` flag, never "Resolved".
- Core includes `verdict` in a recommendation only when it recommends an action.
