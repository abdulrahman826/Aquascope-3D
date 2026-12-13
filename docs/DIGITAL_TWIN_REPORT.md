# AquaScope 3D digital twin: report

The work is on the local branch `main`, in commits `2441b75` and the commit after it. Nothing was pushed or deployed.
AquaScope Main (Core) is unchanged: c569ccc, clean.

## 1. Audit findings (before this phase)

| Area                  | Found                                                                                                                                                                                                                                   |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Topology and identity | Core's Net1 (`/api/network`): 11 nodes and 13 links, with refs `node:<id>` and `link:<id>`. Selection, hover, related highlighting and the inspector already worked.                                                                    |
| Geometry              | Six Blender component models, instanced steel pipes with water inside, flanges. The layout is schematic, not to scale.                                                                                                                  |
| Flow data             | The 72 h scenario packages hold flow for **2 links only** (the flow meters, observed and nominal). The 96 h remediation run has every link.                                                                                             |
| **Key finding**       | Core's `aquascope.simulation.hydraulic_run` computes clean flow for **every** pipe and junction pressure for every junction. `run_scenario` then keeps only the meters. The package's `truth.hidden_state` is the same run's pressures. |
| Core execution        | A local live proxy (`scripts/live-server.mjs`) already ran real Core jobs on an isolated Core copy, but only from the Fault Laboratory form.                                                                                            |
| Timeline              | Replay, step and scrub, with no speed control, rewind or end.                                                                                                                                                                           |
| Missing               | Introduce Leak from the 3D view, water in unmeasured pipes, view modes, colour modes, a cutaway environment, simulated values in the inspector.                                                                                         |

## 2. Architecture now

```
AquaScope Core (isolated copy, c569ccc, unmodified)
  └─ tools/core-export/scenario_runner.py   (runs in Core's venv; calls Core routes + functions only)
       ├─ full      → scenario package (unchanged contract)        library/scenarios/*.json + manifest + ROOT
       └─ sim       → Core's full hydraulic state (new sidecar)    library/sim/*.json + manifest + ROOT
scripts/live-server.mjs (127.0.0.1)  → /live/run → both of the above, for one new run (Introduce leak)
AquaScope 3D
  ScenarioContext → verifies package (sha256, schemas) + sidecar (sha256, time axis, ids, commit)
  Workstation → water source × view × colour → NetworkScene (R3F)  ·  Inspector  ·  Timeline
```

## 3. Feature status

| Feature                                                                                                                                                                        | Status                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Real topology, component identity, selection, related highlighting                                                                                                             | Fully implemented and tested                                                                                                                                                                                            |
| Inspector: pipe (ends, length, diameter, meter, simulated flow and direction), junction (elevation, pressure measured and simulated, connections), sensors (observed vs model) | Fully implemented and tested. Material, roughness, tank geometry and junction demand are not in Core's data, and the inspector says so.                                                                                 |
| Water in every pipe from Core data: Measured / Normal network / With the fault                                                                                                 | Fully implemented and tested                                                                                                                                                                                            |
| Water shader: ripples, highlight, suspended particles moved by Core's flow; direction, zero, reverse and missing handled                                                       | Fully implemented and tested                                                                                                                                                                                            |
| Timeline: rewind, play/pause, step, end, speed, scrub; everything follows the selected sample                                                                                  | Fully implemented and tested                                                                                                                                                                                            |
| Introduce Leak, live Core run (local proxy)                                                                                                                                    | Implemented and tested with real Core: a large leak on pipe 12 at day 2 14:30, 15 s. Production use awaits Core's supported interface (C1, C3).                                                                         |
| Introduce Leak without Core: unavailable state and the labelled pre-generated run                                                                                              | Fully implemented and tested                                                                                                                                                                                            |
| Leak effect synchronised with the timeline; never for hypotheses, sensor faults or the normal network                                                                          | Fully implemented and tested                                                                                                                                                                                            |
| View modes: Infrastructure, Underground (illustrative cutaway), Schematic (plan), X-ray                                                                                        | Fully implemented and tested                                                                                                                                                                                            |
| Colour modes: Sensors, Pressure, Change vs normal                                                                                                                              | Fully implemented and tested                                                                                                                                                                                            |
| Before / after                                                                                                                                                                 | Partially implemented. Normal vs fault is in the Command Centre. Fault vs remediated is in the Interventions 96 h view. The two timelines are kept apart by design, so there is no synchronised three-way split screen. |
| Core diagnosis and intervention results                                                                                                                                        | Already in place (Investigation, Interventions, Evidence Centre), unchanged                                                                                                                                             |
| Leak sized by Core's outflow on the 72 h timeline                                                                                                                              | Not implemented: Core does not export it (C2). Sized by the injected severity instead.                                                                                                                                  |
| Tank level                                                                                                                                                                     | Not implemented: Core gives no tank geometry (C4)                                                                                                                                                                       |
| Valves                                                                                                                                                                         | Not applicable: Net1 has no modelled valves                                                                                                                                                                             |
| Roads and buildings                                                                                                                                                            | Not implemented: they would suggest a real place, and Net1 is schematic                                                                                                                                                 |
| Level of detail, adaptive quality                                                                                                                                              | Not implemented. Profiles are chosen manually; the scene is small (23k triangles).                                                                                                                                      |

## 4. Screenshots (RTX 3050, 1600×900)

All are in `docs/screenshots/`:

- 01: reference network, water from Core's normal-network model
- 02: Fault Laboratory
- 03: leak on pipe 22, Core's simulation of the fault in every pipe, inspector showing simulated flow
- 04–08: the other pages
- 09–10: phone width
- 11: underground cutaway
- 12: X-ray with pressure change vs normal
- 13: the Introduce Leak dialog when Core is not running

## 5. 3D asset pipeline

`tools/blender/build_assets.py` (headless Blender 5.3) builds six GLB archetypes: junction, reservoir, tank, pump,
pressure sensor, flow meter.

- Named materials: Tint, Trim, Dark, Concrete, Water.
- The archetypes are merged per material at load time.
- Pipes and flanges are procedural and instanced, not one model per pipe.
- The cutaway is procedural: three inward-facing walls with a soil-layer texture (canvas, 4×128 px), and a paved surface
  with an opening. Backface culling means the walls never hide the network from outside.

## 6. Water rendering

- Each pipe is an inner water core inside a translucent steel shell; all pipes take 3 instanced draws.
- The fragment shader moves everything along the pipe axis at `uTime × flow`:
  - two crossing ripple trains;
  - flow streaks;
  - hashed cells that form suspended particles.
- It also adds a narrow highlight and a fresnel rim.
- How the flow value is used (`waterState`, unit-tested):
  - direction from the sign;
  - speed is the square root of |flow| ÷ the largest |flow| across this scenario's sources;
  - below 0.05 L/s, the water is still;
  - no value means a desaturated, still pipe;
  - a closed pipe is dark.
- X-ray thins the wall to 4–42 % opacity and brightens the water. Schematic makes the wall opaque.
- No CFD, no screen-space refraction, no extra lights. The leak spray uses at most 160 GPU-animated points (High).

## 7. Inspection and sensor data

- Every value shows its source file and pointer.
- Measured values (observed), Core model values (nominal), the fault simulation (simulator truth) and values computed
  here (residuals, marked \*) are labelled separately.
- The flow-meter row says whether this pipe has a meter. No pipe is implied to have its own sensor.

## 8. Introduce Leak and Core integration status

1. Select a pipe, then choose Introduce leak.
2. Choose a size: Small, Medium or Large, which are Core severity 0.2, 0.5 or 0.8.
3. Choose a start time: "Let Core choose" (from the seed), or "At the selected time", snapped to Core's 30 min step
   within 108000–158400 s. Times outside that range are disabled.
4. The request goes to `POST /live/run`. The proxy validates it against Core's exported capabilities and runs Core's
   full chain on the isolated copy.
5. The result is checked:
   - the package is schema-checked;
   - the sidecar is checked against the package's hidden state;
   - the app verifies both.
6. The Command Centre opens on that pipe, 2 h before onset, with "Show the injected fault" on. Press Play to see the
   leak begin at Core's start time.

The dialog shows Waiting, Running (with Core's real steps), Completed, Failed (Core's message, Try again, nothing
loaded) or Unavailable. Nothing is shown before Core returns.

**Status:** this works locally with real Core. A supported, non-local path needs items C1 and C3 from
`docs/CORE_INTEGRATION_CONTRACT.md`.

## 9. Package contract

Unchanged. The 98 scenario packages are byte-identical, and their manifest root has not changed.

`library/sim/` is a separate addition:

- schema `aquascope.sim` 1.0.0;
- its own manifest, which pins the library manifest's sha256;
- a root embedded in the build.

`tests/unit/sim.test.ts` checks the root, every file hash, scenario coverage, and that each file is the same run as its
package.

## 10. Performance (this laptop, Chrome, 1600×900, 60 Hz display, `docs/perf/twin-*.json`)

| Run                  | Orbit avg / 1% low FPS | GPU ms median / p95 | Fault scene, every pipe flowing and leak: avg / 1% low | Underground | X-ray     | Draw calls (overview) |
| -------------------- | ---------------------- | ------------------- | ------------------------------------------------------ | ----------- | --------- | --------------------- |
| RTX 3050 · Balanced  | 60.1 / 44–49           | 1.2–1.4 / 2.4–2.5   | 60.1 / 41–53                                           | 60.1 / 54   | 60.1 / 42 | 61                    |
| Intel UHD · Balanced | 60.1 / 50              | 0.8 / 1.9           | 60.0 / 54                                              | 59.8 / 45   | 60.0 / 41 | 61                    |
| Intel UHD · Low      | 60.1 / 48              | 0.6 / 1.7           | 60.1 / 55                                              | 60.2 / 46   | 60.0 / 54 | 60                    |

- Triangles: 23.3k in the overview.
- GPU objects (geometries, textures, programs) stayed at 35 / 5 / 19 across scenario rounds, so there was no growth.
- p95 frame interval: 17.6–18.9 ms.
- Occasional single frames reach 24–40 ms. They show as the lower 1% lows and were not traced to a cause.
- Load: 0.9–2.8 s across runs, with high run-to-run variance.
- Idle with animation off: 0 frames rendered. With animation on, the water now moves continuously wherever Core gives
  flow, so the loop runs.
- Not measured:
  - GPU memory in bytes; the browser exposes only object counts.
  - Rates above 60 Hz; the display caps them.
- Both the RTX 3050 (60 FPS target) and integrated graphics on Low (30 FPS target) meet their targets at this scene
  size.

## 11. Tests (all run in this session)

- Lint, typecheck and format: clean.
- vitest: 117 passed. The new ones cover:
  - sidecar = package hidden state;
  - meters agree within noise;
  - wrong file, wrong time axis, missing pipe or null value are refused;
  - the manifest and every hash;
  - start-time snapping.
- Extractor: 38 passed. `check-dist`: OK.
- Playwright: 46 passed. The new ones cover:
  - water sources and the truth gate;
  - the leak appears at onset and disappears when rewound;
  - no leak on the normal network or for a sensor fault;
  - the four view modes and the pressure legend;
  - Introduce Leak unavailable → pre-generated run;
  - tank riser refused;
  - a failed Core run shows failure and loads nothing.
- Real Core run: verified by hand in the browser, as described in §8. It is not in CI, because it needs the Core copy.

## 12. Limitations

- **The fault simulation is clean:** no sensor noise and no model mismatch on the sensors. It is labelled as simulator
  truth and appears only once "Show the injected fault" is on.
- **The normal-network water** is Core's nominal model, not this scenario's network with its mismatch.
- **Leak size and position:** the leak is sized by severity and drawn at the pipe midpoint (C2, C5).
- **Before/after across the 72 h and 96 h timelines is not one synchronised view.** They are different Core
  simulations.
- **The underground cutaway is illustrative.**
- **Phone layout is basic.**

## 13. How to run

```
cd C:\Users\rehan\aquascope-3d
npm install
npm run build
npm run preview            # http://localhost:4173
```

For Introduce Leak with real Core, run this in a second terminal:

```
$env:AQUASCOPE_CORE_COPY = "C:/Users/rehan/aquascope-core-copy"; npm run live
```

Rebuild the simulation sidecars after rebuilding the library with
`py -3.12 -I tools/core-export/build_library.py C:/Users/rehan/aquascope-core-copy --sim`. See `docs/RUNBOOK.md`.

## 14. Tasks for the AquaScope Main developer

These are C1–C5 in `docs/CORE_INTEGRATION_CONTRACT.md`:

1. Expose the full hydraulic state (and the nominal state) through a supported route.
2. Export the leak outflow on the 72 h timeline.
3. Add a job API for scenario runs.
4. Add pipe roughness and material, and tank geometry, to `/api/network`.
5. State the leak position used along the pipe.
