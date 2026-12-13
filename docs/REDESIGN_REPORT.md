# AquaScope 3D redesign: the network is the product

The work is on the local branch `main` and was not pushed. AquaScope Main (Core) is unchanged: c569ccc, clean.

## Why it still looked like a diagram (audit)

| Finding                          | Cause                                                                                                                                                                             |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Thin lines                       | The pipes were real 3D geometry, but the overview camera stood about 3 network-widths away. A 1.6 km pipe was 16 world units long with a radius of 0.2–0.4, so it read as a line. |
| Sticks to the tank and reservoir | Links with a 5–7 unit rise were drawn as single sloping cylinders.                                                                                                                |
| Diagram feel                     | No ground, chambers, structures or surroundings. Labels and AI hypothesis tags were on by default.                                                                                |
| Dashboard                        | Opening the app led to the Command Centre: a 35 % side panel, a strip-chart timeline and three toolbars. The last view chosen (often Schematic) was kept.                         |
| Reusable                         | Topology and identifiers from Core, the water shader, Core's full hydraulic state (`library/sim`), Introduce Leak, sensor data and the Blender pipeline. All of it is reused.     |

## What changed

**Home is now the 3D twin (`#/`, route `twin`).**

- The scene fills the window.
- Top bar: logo, network selector (Core provides one network: EPANET Net1), simulation status (normal, or "leak on pipe X" with the onset, plus whether Core live is running), view switch, Display, Analysis menu and Hide UI.
- Bottom strip: play/pause, timeline, speed, and Reset (time and camera). When a leak is shown, a With leak / Normal switch appears.
- A collapsible component explorer.
- An inspector that appears only when something is selected.
- **H**, or Hide UI, hides every panel. A faint "Show interface" button stays in the corner.
- The dashboard pages are unchanged, under Analysis:
  - Command Centre, Fault Laboratory, Investigation, Interventions, Evidence Centre;
  - the Operator Exercise and its safeguards.

**Physical network** (`src/scene/layout.ts`, `world.tsx`, `NetworkScene.tsx`, `tools/blender/build_assets.py`):

- **Pipes.** Steel pipes with radius from Core's diameter (0.33–0.66 units), lying in open trenches below a ground surface. Flanged joints at every fitting.
- **Risers.** A link that rises more than 2 units (tank riser 110, pump link 9) becomes:
  - a horizontal run;
  - a 90° flanged elbow (Blender asset);
  - a vertical riser under the high node.

  The path still starts and ends at Core's two nodes, in Core's from → to order. This is unit-tested; no connection was added.

- **Junctions.** Precast concrete inspection chambers (Blender), with the fitting body inside and pipes entering through the walls.
- **Pump 9.** An open concrete dry well with a guard rail and a control kiosk (Blender). The pump set stands inside and is visible from above.
- **Reservoir 9.** The basin sits on an earth embankment, a smooth turned profile.
- **Tank 2.** On a four-leg steel tower, with the riser running up the middle.
- **Sensors.** The pressure transmitters and flow meters are the existing Blender models, scaled to the new pipes.
- **Surroundings (illustrative).**
  - Terrain that follows the buried junctions.
  - Roads beside every main, with gravel verges over the trenches.
  - Seeded buildings and trees, unit-tested to stay off every main and structure.
  - The bottom line on screen says: "Layout schematic; surroundings illustrative, not a real place."

**Views:**

- **Infrastructure:** open trenches.
- **Underground:** the ground is see-through, buildings are ghosted, and the soil section shows on the cut faces.
- **X-ray:** the pipe walls are nearly clear.
- **Schematic:** plan view on a plain ground, available only when chosen.

**Water.** The same Core-driven shader as before, now continuous along each pipe's path (`aOff`) and through the riser runs.

- On opening, the timeline plays Core's 72 h normal-network model, so speeds follow Core's demand pattern.
- With a leak shown, it plays Core's simulation of that leak.
- Where Core has no value, the water is still.

**Inspector.** Each component shows only what Core provides, and states where each value comes from:

| Component | Shows                                                                                                                                                                                                                     |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pipe      | Ends (clickable), diameter, length; Core flow with direction; the change against the normal network; a 72 h history with the time marked; the meter reading if the pipe has a meter and a scenario exists; Introduce leak |
| Junction  | Elevation, connected pipes, Core pressure with history; the sensor reading only within a scenario                                                                                                                         |
| Pump      | Core flow and history; "head, speed, power: not in Core's data"                                                                                                                                                           |
| Tank      | "Water level: not in Core's export"; whether it is filling or draining, from the riser's Core flow                                                                                                                        |
| Reservoir | Fixed head                                                                                                                                                                                                                |

**Introduce leak**

1. Select a pipe and choose Small, Medium or Large: Core severity 0.2, 0.5 or 0.8.
2. Core runs the simulation through the local live proxy, or, if the proxy is not running, the dialog says so and offers Core's pre-generated run.
3. The view opens on the pipe 2 h before Core's onset and plays (when animation is on).
4. After the onset:
   - water jets from the pipe and collects in the trench;
   - the status changes to "leaking since…";
   - the inspector shows the change in flow against the normal network.
5. Scrubbing back before the onset removes the leak, so the event can be replayed. The **Normal** button shows the same moment without the leak.

## Status

| Feature                                                                                                        | Status                                                                                                                                                                                                            |
| -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Full-screen 3D home, minimal chrome, hide-all, explorer, contextual inspector                                  | Fully implemented and tested (`tests/e2e/twin.spec.ts`)                                                                                                                                                           |
| Physical network: pipes, elbows and risers, chambers, pump dry well, tank tower, reservoir embankment, sensors | Fully implemented; topology and placement unit-tested (`layout.test.ts`, `world.test.ts`)                                                                                                                         |
| Illustrative terrain, roads, buildings, trees                                                                  | Fully implemented and labelled illustrative                                                                                                                                                                       |
| Water in every pipe from Core (normal / with leak)                                                             | Fully implemented and tested: values compared with `library/sim`                                                                                                                                                  |
| Introduce leak via the pre-generated run; leak follows time; replay; Normal comparison                         | Fully implemented and tested                                                                                                                                                                                      |
| Introduce leak via a live Core run                                                                             | Works through the local proxy, as tested in the previous phase; not re-run in this phase. A supported interface still needs Core: `docs/CORE_INTEGRATION_CONTRACT.md`                                             |
| Adaptive quality                                                                                               | Implemented: drei `PerformanceMonitor`. If the frame rate stays low, shadows go off and the scene renders at native resolution, one way. Measured on the Intel GPU.                                               |
| Level of detail                                                                                                | Partially implemented: quality profiles change terrain resolution, texture size, the number of buildings and trees, shadows and particles. There are no per-model LOD meshes; the models are 0.4k–3.4k triangles. |
| Tank level, pump head and power, pipe material and roughness                                                   | Not implemented: Core does not export them, and the inspector says so                                                                                                                                             |

## Performance (this laptop, Chrome, 1600×900, 60 Hz display; `docs/perf/redesign-*.json`)

| Run                  | Home, water moving: avg / 1% low FPS | Underground         | X-ray               | With leak | GPU ms median / p95 | Draw calls, triangles |
| -------------------- | ------------------------------------ | ------------------- | ------------------- | --------- | ------------------- | --------------------- |
| RTX 3050 · Balanced  | 60.0 / 46                            | 60.1 / 45           | 60.1 / 45           | 60.1 / 47 | 1.7 / 3.9           | 202, 188k             |
| Intel UHD · Balanced | 56.0 / 27, then adapts               | 60.1 / 48 (adapted) | 60.0 / 38 (adapted) | 60.0 / 48 | 1.1 / 2.1           | 202 → 110 adapted     |
| Intel UHD · Low      | 60.0 / 45                            | 60.0 / 52           | 60.0 / 38           | 60.0 / 39 | 1.0 / 2.3           | 100, 77k              |

The draw-call count includes the shadow pass.

- **The orbit stress test is pessimistic.** It renders an extra frame on top of the app's own loop while the water animates. On Intel Balanced it showed 33 FPS, and one stall of about 200 ms when the adaptation recompiled the shaders.
- **No GPU object growth** across scenario rounds: 54 geometries, 7 textures.
- **Load:** 0.9 s (Intel) and 2.6 s (RTX), with high run-to-run variance.
- **Not measured:** GPU memory in bytes, and rates above 60 Hz.

## Tests run

- Lint, typecheck and format: clean.
- vitest: 121 passed. The new ones cover:
  - paths start and end at Core's nodes, in from → to order;
  - water offsets are continuous through elbows;
  - the riser geometry;
  - the ground covers every junction;
  - the structures sit only at Core's components;
  - buildings and trees stay off the mains, deterministically.
- Playwright: 51 passed. The new `twin.spec.ts` covers:
  - full-screen home, with chrome under 12 % of the window;
  - no diagnosis text and no labels;
  - 13 moving links;
  - inspector values equal to Core's `library/sim` at two times;
  - pump and tank "not in Core's data" lines;
  - hide and show;
  - the four views;
  - Analysis reaches the Operator Exercise;
  - Introduce leak → onset → leak appears, Normal hides it, rewind removes it, Clear.

  Four older tests now open `#/command` explicitly, because `/` is the twin.

- The Python extractor tests were not re-run: no Python changed.

`PW_REUSE=1` lets Playwright use an already running `npm run preview` of this checkout.

## Limitations

- **Layout and scale.** Net1's coordinates are schematic. The plan layout, the riser routing, the 2.5× elbow radius and the pipe radii are visual. Elevation is exaggerated 0.15×.
- **The surroundings are illustrative.** Roads, buildings, trees and terrain are not data.
- **Leak position.** The leak is drawn at the middle of the pipe's main run, sized by Core's severity rather than its outflow (C2 and C5 in the contract).
- **Fault visibility after a reload.** The reveal flag is not persisted, so after a reload a scenario shows "injected fault hidden" with a Show button. This matches the Command Centre and protects the Operator Exercise.
- **Live Core runs** only through the local isolated copy.

## Run

```
cd C:\Users\rehan\aquascope-3d
npm run build
npm run preview        # http://localhost:4173 opens the 3D twin
```

To have Introduce leak run Core live, start the proxy in a second terminal:

```
$env:AQUASCOPE_CORE_COPY = "C:/Users/rehan/aquascope-core-copy"; npm run live
```

Rebuild the models after changing `tools/blender/build_assets.py`:

```
"C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" -b --factory-startup -P tools/blender/build_assets.py -- public/assets
```
