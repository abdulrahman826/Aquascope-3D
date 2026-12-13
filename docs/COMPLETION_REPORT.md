# Completion report: complete application directive

Branch `main`, local only. Nothing pushed or deployed. AquaScope Core (`C:/Users/rehan/aquascope`) untouched at c569ccc
(clean); the isolated copy is also clean at c569ccc (only its git-ignored run cache grew).

## Commits (this directive)

| Commit  | Content                                                                                       |
| ------- | --------------------------------------------------------------------------------------------- |
| d885655 | Scenario Library (98 Core-generated scenarios) and local live proxy                           |
| e20286e | Fault Laboratory, Investigation, Interventions with remediation verification, Evidence Centre |
| a3be97c | Blender-built component models (GLB) with fallback; clickable topology in the inspector       |
| (this)  | Completion report                                                                             |

Earlier in the same programme: ac867e5 (claim-6 evidence + exercise replacement), b11f0ba (Phase 1 shell).

## Status by phase

| Phase                      | Status | Notes                                                                                                                                                                       |
| -------------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0 Revalidate               | Done   | Tests green before changes; Core and copy clean                                                                                                                             |
| 1 Command Centre           | Done   | Orbit/pan/zoom, selection, inspector with connections, observed vs model vs truth (on request), legend, tablet width checked                                                |
| 2 Fault Laboratory         | Done   | Supported faults only, unsupported stated; library (98) + live; validation; explicit pre-generated / live / failed                                                          |
| 3 Investigation            | Done   | Class vs pair probability, abstention/ambiguity, measurement or "none", confirmation, event timeline (144 scores / 145 samples, no padding)                                 |
| 4 Interventions            | Done   | Ranked candidates, predicted consequences, baseline, Approve/Reject, results only after approval                                                                            |
| 5 Remediation verification | Done   | Before/after 3D on Core's 96 h run only; derived `leak_pipe_*` listed, not drawn; status only from Core's outcome. "Partially resolved" never shown: Core has no such state |
| 6 Evidence Centre          | Done   | All directive figures with conditions; 600 cases; integrity (39/39, 549/549)                                                                                                |
| 7 Operator Exercise        | Done   | Unchanged behaviour; all exercise e2e tests pass                                                                                                                            |
| 8 Blender assets           | Done   | Six GLBs, about 190 KB in total; placeholder fallback                                                                                                                       |
| 9 Integration/UX           | Partly | Loading/empty/error states, provenance, onboarding, keyboard (native controls) done. **Incomplete:** phone-width (375 px) layout not adapted or verified; few tooltips      |
| 10 Tests                   | Done   | Journeys A–G and the listed edge cases (see below)                                                                                                                          |
| Performance                | Partly | Measured on Intel UHD only. **Not measured on an RTX 3050**                                                                                                                 |

## Live vs pre-generated

- **Library:** 98 scenarios produced by Core c569ccc in the copy; SHA-256 manifest pinned in the build. Intervention
  results were computed at generation time and are shown only after approval, labelled "pre-generated".
- **Live** (`npm run live`): Core runs now (about 15–20 s, real step times shown). An approval triggers a new Core run of
  that intervention (about 14–20 s). Live results are not kept across reloads.
- **Failed:** shown as failed, with the reason; nothing from the attempt is displayed.

## Library validation

All 98 documents pass the app's own loader in `tests/unit/library.test.ts`. Membership: 0 overlaps with Core's 24
git-tracked data files. Seeds start at 8,000,001; the exercise's id, nonce and seed are in no library file (guard
test). Categories: 69 straightforward, 14 abstention, 7 difficult, 5 ambiguous, 3 normal.

## Evidence integrity

The Phase 0 evidence files are byte-identical (pinned SHA-256 test). `core_evaluation.json` was added as Core's exact
git blob (sha256 2ae2ab07…).

## Exercise privacy

The reveal and the private inputs remain git-ignored. Guard tests confirm the exercise's id, nonce and seed are absent
from the evidence, the library and every tracked file.

## Test results (last run)

- lint, typecheck and format: clean.
- vitest: 105/105.
- Extractor: 38/38.
- Playwright (production build, real Chrome): 39/39.
- `check-dist`: OK.

## Performance (Intel UHD, Chrome, e2e probe)

- Scene: 115 draw calls, 27k triangles; median 0.8 ms and p95 1.2 ms per frame.
- Live run: 16.3 s; live remediation: 13.7 s.
- Library build: about 3.5 min with 4 workers.
- Main JS bundle: 1.57 MB (412 KB gzip).

## Known limitations

- Single network (Net1), simulated only. Throttling is a stand-in for a valve.
- No comparison with a no-fault run (Core issue G3).
- Interventions are idealised model operations.
- One live job at a time.
- Phone layout not verified.
