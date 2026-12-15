> **SUPERSEDED (2026-12-15)** by AquaScope Main's `docs/integration/AQUASCOPE_CONTRACT_2.0.md` (the single authoritative integration specification). AquaScope Main now produces every package and serves live sessions; this app imports contract 2.0 only. Kept unchanged below for the record.

# Integration compatibility record

| Field              | Value                                                                                                            |
| ------------------ | ---------------------------------------------------------------------------------------------------------------- |
| Core repository    | AquaScope Core (separate owner)                                                                                  |
| Core commit pinned | `c569ccc664d14a8300f32e11cea3949d21c5f52d`                                                                       |
| Producer           | `aquascope-3d/extract-interim` (temporary; Core exporter does not exist yet — G1)                                |
| Package contract   | `docs/PACKAGE_CONTRACT.md` v1.0 draft — **Core acceptance: PENDING** (sent by the project owner, not by tooling) |

## Open Core gaps

| #      | Status                                       | Summary                                                                                                                                                       |
| ------ | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| G1     | open                                         | No Core package exporter; interim extractor used                                                                                                              |
| G2     | open                                         | K-way posterior only as text in `confirm.evidence`                                                                                                            |
| **G3** | **open — unresolved Core engineering issue** | No valid no-fault twin: pre-fault pressure differences up to 2.41 m (sensor 31). Cause unknown; effect on diagnosis not established. Twin comparison excluded |
| **G4** | **open**                                     | Scenario simulation has no all-pipe flows; no flow animation on the scenario timeline                                                                         |
| G5     | open                                         | `hidden_state` has no tank/reservoir pressures                                                                                                                |
| G6     | open                                         | No read-only route for stored results (live mode deferred)                                                                                                    |
| G7     | open                                         | API version fixed at `0.1.0`; `/openapi.json` fingerprint used instead                                                                                        |
| G8     | open                                         | No producer signatures                                                                                                                                        |

## Package exports

(filled in by P1)
