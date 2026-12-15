# AquaScope 3D

The operator's 3D workstation for **AquaScope Main** on EPANET Net1. Every engineering value comes from Main (live
session API or Main-produced contract 2.0 packages); this app computes no hydraulics, diagnosis or decision. All values
are simulations, none are field data.

- **3D twin** (`#/`, home): the physical network fills the screen. Introduce a leak on a pipe; Main simulates 72 h; watch
  the 6 instruments drift from Main's normal-network model; **Investigate** (Main diagnoses, measures, applies its
  confirmation gate and decides act now / investigate / abstain); approve, reject or abstain; see Main's simulated
  outcome and the 24 h after the decision; the facilitator reveals the truth with Main's key; replay; reset.
- **Fault Laboratory** (`#/lab`): Main's 98-scenario library (offline) or a live run on Main.
- **Investigation**, **Interventions**, **Command Centre**, **Evidence Centre**: analysis views of library scenarios and
  Main's published benchmark (with its legacy/corrected hydraulic-model note).
- **Operator Exercise** (`#/exercise`): Incident C, a Main-produced package verified against the embedded registry;
  decision lock; facilitator reveal against the commitment; Trust Receipt.

Contract: AquaScope Main `docs/integration/AQUASCOPE_CONTRACT_2.0.md`. Operating instructions: `docs/RUNBOOK.md` and Main's
`AQUASCOPE_DEMO_RUNBOOK.md`. Limitations: Main's `AQUASCOPE_KNOWN_LIMITATIONS.md`.

## Quick start

```
npm install
npm run build && npm run preview     # http://localhost:4173 (start AquaScope Main for live runs)
```

## Limitations

- One exercise incident ("Incident C"): a demonstration scenario produced by Main, deliberately not one of its
  benchmark cases (`docs/EXERCISE_REPLACEMENT.md`). All values come from Main simulations; none are field data.
- Integrity, not authenticity: the registry detects accidental or unregistered changes. It does not prove who produced a
  package, that the diagnosis is correct, or that the simulation is physically valid.
- The decision lock is enforced in-session by the app; across reloads it lives in browser storage, which is not
  tamper-proof. Edited records are detected only when they become inconsistent (they then open the recovery screen).
- Truth separation is not access control: whoever holds the reveal files can read them.
- Schematic layout, not to scale. Before the reveal, pipe water shows Main's model of the normal network (labelled
  "expected, not measured"); the true network's flows appear only after the authorised reveal. The 72 h record and the
  96 h remediation run are separate timelines. (Core issue G3 is resolved: it was a leak-split defect, now fixed in Main.)
- Library scenarios are demonstration scenarios, not evaluation cases; one intervention result says nothing about other
  scenarios. Interventions are idealised model operations; Net1 has no modelled valves.
- Live runs need AquaScope Main on the same machine (loopback). Main runs one EPANET job at a time (about 0.4 s to
  simulate, 1–2 s to investigate).
