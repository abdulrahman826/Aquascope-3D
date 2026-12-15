> **SUPERSEDED (2026-12-15)** by AquaScope Main's `docs/integration/AQUASCOPE_CONTRACT_2.0.md` (the single authoritative integration specification). AquaScope Main now produces every package and serves live sessions; this app imports contract 2.0 only. Kept unchanged below for the record.

# What AquaScope 3D needs from AquaScope Main (Core)

This is for the Core developer. AquaScope 3D does not modify Core.

## Today: a local path that works

"Introduce leak" works end to end on the developer machine, through this chain:

| Step | What happens                                                                                                                                                                                                                                     |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1    | The browser sends `POST /live/run`.                                                                                                                                                                                                              |
| 2    | `scripts/live-server.mjs` (127.0.0.1 only) validates the request against Core's exported capabilities.                                                                                                                                           |
| 3    | `tools/core-export/build_library.py --live` runs.                                                                                                                                                                                                |
| 4    | `tools/core-export/scenario_runner.py` runs inside an **isolated copy** of Core at c569ccc, in Core's own virtualenv.                                                                                                                            |
| 5    | It calls Core's own FastAPI routes through `TestClient`: run, telemetry, diagnosis, investigation, measure, confirm, plan, verify. It also calls Core's own functions: remediation `simulate.run`, `metrics.evaluate` and `TrueNetwork.outcome`. |
| 6    | The scenario package is written, plus a simulation sidecar from `aquascope.simulation.hydraulic_run`.                                                                                                                                            |

Tested here: a large leak on pipe 12, starting at day 2 14:30, took 15 s. Core reported a 26.4 mm leak opening, and
its diagnosis was AMBIGUOUS_DIAGNOSIS.

The weak point is that the sidecar calls an **internal** Core function, `hydraulic_run`. It is called with the same
arguments `run_scenario` uses. At export, the file is refused unless its pressures match the hidden state that
`run_scenario` returned. That makes the sidecar correct today, but nothing in Core promises that the function will keep
working this way. The items below turn this local path into a supported interface.

## Requested from Core

### C1. Full hydraulic state of a scenario (highest priority)

`run_scenario` computes clean flow for every pipe and the pump, and clean pressure for every junction. It then keeps
only the 2 flow meters. Please expose the full set:

```
GET /api/scenarios/{scenario_id}/hydraulic_state
200 {
  "scenario_id": "abrupt_leak-…",
  "classification": "simulator_truth",
  "time_s": [0, 1800, …, 259200],          // the telemetry time axis, same length
  "flow_L_s":   { "<link id>": [..] },       // every pipe + pump, + = start node → end node
  "pressure_m": { "<junction id>": [..] },   // every junction
  "source": "aquascope.simulation.hydraulic_run",
  "units": { "flow": "L/s", "pressure": "m", "time": "s" }
}
404 unknown scenario
```

Also, for the normal network:

```
GET /api/network/nominal_state  →  same body, classification "model_output", source "aquascope.simulation.nominal"
```

With these, AquaScope 3D stops calling the internal function. The sidecar format (`library/sim/*.json`, schema
`aquascope.sim` 1.0.0) maps one-to-one onto these bodies.

### C2. Leak outflow over time (72 h scenario)

```
GET /api/scenarios/{scenario_id}/hydraulic_state  →  add "leak_flow_L_s": [..]   (null when the class is not a leak)
```

The 3D leak effect is currently sized by the injected severity. With this series it can be sized by Core's actual
outflow at each sample. The 96 h remediation run already provides this (`leak_flow_L_s`).

### C3. Scenario run as a job

`POST /api/scenarios/run` is synchronous. The full chain takes 15–60 s on this machine. Please add a job interface
like the proxy's, so the UI can show real progress without a local proxy:

```
POST /api/jobs            body: ScenarioSpec (+ "chain": ["diagnosis","investigation","plan","verify"])
202 { "job": "<uuid>" }
GET  /api/jobs/{job}      { "state": "running|done|failed|timeout", "steps": [{"name","seconds"}], "error": null }
GET  /api/jobs/{job}/result   the same documents the routes return today
```

Requests must be validated by Core's own `ScenarioSpec`. The limits the app currently reads from Core are below.

| Field         | Allowed                                                                                                                |
| ------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `event_class` | `abrupt_leak` for Introduce leak                                                                                       |
| `location`    | one of `valid_locations("abrupt_leak")`: pipes 10, 11, 12, 21, 22, 31, 111, 112, 113, 121, 122 (110 is the tank riser) |
| `severity`    | 0–1. The app's presets are 0.2, 0.5 and 0.8.                                                                           |
| `start_time`  | 108000–158400 s, a multiple of 1800                                                                                    |
| `mismatch`    | 0–0.3. The app uses 0.05.                                                                                              |

Invalid requests should return 422 with Core's message. The app already shows these messages without changing them.

### C4. Network properties the inspector cannot show yet

`GET /api/network` gives each pipe's length and diameter. It does not give roughness, material, or minor loss. It also
does not give tank geometry (diameter, minimum, initial and maximum level), which is needed to draw a tank level from
`tank_volume_m3`. Please add them if EPANET has them. The inspector currently says "not in Core's network data".

### C5. Leak position along the pipe

If the leak is modelled at a point (or at a node) rather than spread along the pipe, please say where. The app
currently draws it at the pipe midpoint and states that in the legend.

## What AquaScope 3D guarantees in return

- Core's data is never edited. Every value is drawn with its source: route or function, file, and JSON pointer.
- The app never shows a value Core did not produce, and never fills a gap. A missing series is shown as unavailable.
- Simulator truth, meaning the fault simulation and the injected fault, is shown only on request. It is never shown in
  the Operator Exercise.
- The scenario package contract is unchanged. Additions such as `library/sim` are separate, hashed files with their own
  manifest.
