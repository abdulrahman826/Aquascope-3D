# AquaScope 3D

Recorded-package incident player for AquaScope Core scenario packages: verify a package, explore the network in 3D,
replay the evidence, lock a decision, then let a facilitator supply the reveal and produce a Trust Receipt.

See `docs/BLUEPRINT.md` (development contract), `docs/PACKAGE_CONTRACT.md` and `docs/INTEGRATION_COMPATIBILITY.md`.

## Quick start

```
npm install
npm run build && npm run preview     # http://localhost:4173
```

Operating instructions, regeneration and test commands: `docs/RUNBOOK.md`.

## Limitations (first slice)

- One recorded scenario (primary leak on EPANET Net1). All values come from Core simulations; none are field data.
- Integrity, not authenticity: the registry detects accidental or unregistered changes. It does not prove who produced a
  package, that the diagnosis is correct, or that the simulation is physically valid.
- The decision lock is enforced in-session by the app; across reloads it lives in browser storage, which is not
  tamper-proof. Edited records are detected only when they become inconsistent (they then open the recovery screen).
- Truth separation is not access control: whoever holds the reveal files can read them.
- Schematic layout, not to scale; no flow animation (Core provides no all-pipe flows for the scenario, G4); no
  comparison with a no-fault run (unresolved Core issue G3).
- Placeholder 3D components; the asset registry (`src/scene/registry.ts`) is where Blender GLBs will plug in later.
