# Visual transformation: report

Branch `main`, local only. Nothing pushed or deployed. AquaScope Core is unchanged (c569ccc, clean). The package
contract, identifiers, units, time semantics, probability and verification semantics, and the operator/reveal
separation are all unchanged.

## Skills

| Skill                                                       | Used | How                                                                                                                                                                   |
| ----------------------------------------------------------- | ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `taste-ui` (`references/redesign.md`)                       | Yes  | Audit-first upgrade of an existing app: one accent, tinted surfaces, tabular figures, hover and press states, transform/opacity-only motion, reduced motion respected |
| `ui-ux-pro-max`, `motionmaxxing`, `img2threejs`, `remotion` | No   | Not relevant here: video production, image-to-model, or a style database for new designs                                                                              |
| Blender MCP                                                 | No   | Blender was not reachable over MCP; assets are built headless with the installed Blender 5.3 from `tools/blender/build_assets.py`                                     |

## Baseline (before; same machine, Chrome, 1600×900)

Profiled on both adapters in this laptop. Chrome was pinned to each GPU with `--force_high_performance_gpu` or
`--force_low_power_gpu`, and the renderer string was checked in each run.

- RTX 3050 6 GB Laptop GPU: 60.2 FPS average during an orbit, 1% low 56.1; GPU time per frame 0.5 ms median,
  0.8 ms p95.
- Intel UHD Graphics: 60.3 FPS average, 1% low 54.0; GPU time 0.7 ms median, 0.9 ms p95.
- Scene: 108 draw calls, 23.5k triangles, 49 geometries, 1 texture, 4 shader programs.
- Lighting: one ambient and one directional light. Grid floor. Camera top-down at about 60°.
- No UI transitions or keyframes. The render loop was demand-only.
- Load time (navigation until the 3D probe is ready): 851 ms (NVIDIA) and 882 ms (Intel).

## What changed

**Design system**

- Graphite and midnight palette with a single cyan accent for observation and selection, amber for model output
  and uncertainty, red for confirmed failure, and magenta only for simulator truth.
- Segoe UI Variable, tabular figures, sentence-case headings.
- Navigation indicator, hover and press states, and a favicon.
- The 3D palette is test-pinned to the CSS tokens.

**Motion**

- Page transitions: 240 ms fade and rise.
- Inspector, investigation stage, verification result and expanded details reveal on change.
- Class-probability bars grow once and never pulse.
- The timeline cursor glides between samples.
- Live Core shows a running indicator. No progress percentage is invented: Core's real step list is shown.
- Results appear only after Core returns them.

**Camera**

- A 2 s intro: the network emerges from fog. It plays once per browser session and is skipped by any key or
  drag.
- An eased focus on the selected component.
- Related components are highlighted: a node's pipes and neighbours, or a pipe's two end nodes.
- Reset view eases home.
- Framing backs off on portrait screens so the whole network fits.

**Blender assets (v2)**

- Six archetypes, 0.5–3.4k triangles each, 270 KB in total. Named materials: Tint (data colour), Trim, Dark,
  Concrete, Water.
- Junction: a direction-free bolted fitting.
- Reservoir: a concrete basin with a water surface and intake.
- Tank: a ribbed tank with a conical roof and a caged ladder.
- Pump: a pump set with volute, coupling guard, finned motor and baseplate, aligned to the pump link.
- Pressure sensor: a gauge transmitter with an isolation valve.
- Flow meter: a flanged spool with a transmitter.
- At load, meshes are merged per material, so each archetype costs 2–4 draw calls.
- Pipe flanges are procedural (instanced), not separate models. Elbows and tees were not added: Net1 is drawn as
  straight pipes between node fittings, so they would be decoration.

**Pipes**

- Translucent steel shells: see-through at the centre, nearly opaque at the rims. They read as a pipe wall.
- An inner water core inside each shell.
- Flanges at every fitting.
- All pipes take three instanced draws.
- Pick colliders are no longer drawn.

**Water (shader, no simulation)**
Streaks move along the pipe axis only where Core gives a flow for the timeline on screen:

- 72 h scenario: the two flow-meter pipes, from Core's observed series at the selected sample.
- 96 h remediation run: every pipe, from Core's simulated flow.

How the flow value drives the shader:

- Direction comes from the sign, so reverse flow runs backwards.
- Speed is the square root of |flow| ÷ the timeline's maximum.
- Below 0.05 L/s the water is drawn still.
- Where there is no data, the water is drawn still and desaturated, and the legend says so.
- A closed pipe shows dark standing water.

This logic is the unit-tested `waterState`. The two timelines are never merged.

**Tank level** is not drawn. Core gives tank volume but not the tank geometry needed to turn volume into a level,
so any level drawing would be invented.

**Leak effect**

- Particles (GPU-animated, count capped per profile) plus a wet ground patch at the pipe midpoint.
- Shown only for an established leak:
  - on the 72 h scenario, with simulator truth shown, after the injected onset, sized by the injected severity;
  - on the remediation run, while Core's leak model has outflow, sized by that outflow.
- It stops when Core's outflow stops, for example after isolating pipe 22.
- It is never drawn for an AI hypothesis or for a selection.

**Lighting**

- Hemisphere, key and rim lights.
- Procedural studio environment reflections (RoomEnvironment, baked once, no external HDR).
- Fog.
- A contact shadow rendered once after the models load (not every frame).
- No bloom, no post-processing, no dynamic shadow maps.

**Display settings** (header "Display", native `<details>`, keyboard accessible)

| Profile            | Pixel ratio | Anti-aliasing | Reflections | Contact shadow | Leak particles |
| ------------------ | ----------- | ------------- | ----------- | -------------- | -------------- |
| High               | up to 2     | on            | on          | 1024 px        | 160            |
| Balanced (default) | up to 1.5   | on            | on          | 512 px         | 80             |
| Low                | 1           | off           | off         | none           | 24             |

- The profile is chosen by the user, not auto-detected. The adapter string is shown for information.
- Animation can be set to Follow system (`prefers-reduced-motion`), On or Off. With animation off, nothing
  animates and every function still works.

**Rendering behaviour**

- The scene renders on demand when nothing moves; zero frames are rendered while idle after the intro.
- It switches to a continuous loop only while water or a leak is animating, with animation on.
- The browser stops animation frames in hidden tabs.
- No React state changes per frame: uniforms and attributes are mutated in frame callbacks.
- Per-instance materials are disposed on unmount.

**Responsive**

- Below 900 px the layout stacks: header, scrolling navigation, 3D view at 62% of the viewport height, panels,
  timeline.
- The legend starts collapsed.

## Performance after (same machine and probe)

| Run                  | Orbit avg / 1% low FPS | GPU ms median / p95 | Animated scene avg / 1% low FPS (water and leak) | Draw calls       | Load ms |
| -------------------- | ---------------------- | ------------------- | ------------------------------------------------ | ---------------- | ------- |
| RTX 3050 · High      | 60.2 / 58.2            | 0.50 / 0.80         | 60.1 / 55.6                                      | 61 (74 animated) | 919     |
| RTX 3050 · Balanced  | 60.2 / 57.6            | 0.50 / 0.80         | 60.0 / 55.6                                      | 61 (74)          | 946     |
| Intel UHD · Balanced | 60.3 / 57.5            | 0.50 / 0.70         | 60.0 / 56.3                                      | 61 (74)          | 1465    |
| Intel UHD · Low      | 60.3 / 58.9            | 0.40 / 0.60         | 60.0 / 57.4                                      | 60 (73)          | 843     |

Other measurements:

- Triangles: 23.3k. Geometries: 27 (down from 49). Textures: 5 (environment and contact shadow; 1 on Low).
  Shader programs: 18 (6 on Low).
- Frame-time distribution, orbit: p95 16.8–16.9 ms, p99 16.9–17.0 ms, maximum 17.1–18.0 ms. Every run is held at
  the display's 60 Hz refresh. The GPU work per frame is 0.4–0.5 ms, so both adapters have large headroom.
- Idle: 0 frames rendered during 3 s with nothing changing (Intel run; the NVIDIA runs still included the tail of
  the intro).
- Scenario changes: 15 navigations across 5 scenarios. Navigation is 81 ms with animation off. With it on, the
  416 ms recorded is Playwright waiting for the 240 ms page transition to settle; it is not app cost.
- Long session (10 rounds × 5 scenarios, RTX 3050): geometries 35, textures 5 and programs 19 in every round, so
  no GPU resource growth. The JS heap ranged from 20 to 51 MB and kept returning to about 21–28 MB, with no
  rising trend. Garbage collection was not forced deterministically, so that trend is approximate.
- Raw results: `docs/perf/*.json`. Re-run with `node scripts/perf.mjs <high|low> <label> [quality] [off]`.

**Not measured**

- Per-process GPU memory and texture bytes (only object counts are available from the browser).
- Behaviour above 60 Hz: the panel runs at 60 Hz, so FPS is capped there.
- Differences between profiles at a device pixel ratio above 1: the test window ran at ratio 1, so High and
  Balanced render the same pixel count here.

## Screenshots (RTX 3050, 1600×900 and 390×844)

`docs/screenshots/`:

- 01 Command Centre, reference network
- 02 Fault Laboratory
- 03 Command Centre, scenario with leak and simulator truth
- 04 Investigation
- 05 Interventions, candidates
- 06 Interventions, 96 h remediation
- 07 Evidence Centre
- 08 Operator Exercise
- 09–10 phone width

Regenerate them with `node scripts/screens.mjs`.

## Tests

- lint, typecheck and format: clean.
- vitest: 109/109, including 4 new `waterState` tests.
- Extractor: 38/38.
- Playwright: 43/43 (real Chrome, production build).
  - The suite now runs with reduced motion.
  - The new `visual.spec.ts` runs with animation on. It covers: settings persist; no motion and no leak on the
    reference network; water only in flow-meter pipes on the 72 h scenario; a leak only with truth and never for
    a sensor fault; on the 96 h run, flow in every pipe and the leak stopping after isolation.
- `check-dist`: OK.

## Files

- **New:**
  - `src/scene/pipes.tsx`, `src/scene/leak.tsx`, `src/scene/camera.tsx`
  - `src/settings/Settings.tsx`
  - `scripts/perf.mjs`, `scripts/screens.mjs`
  - `tests/unit/water.test.ts`, `tests/e2e/visual.spec.ts`
  - `public/favicon.svg`, `docs/perf/`, `docs/screenshots/`
- **Changed:**
  - `src/scene/NetworkScene.tsx`, `glb.tsx`, `registry.ts`, `palette.ts`, `placeholders.tsx`
  - `src/ui/Workstation.tsx`, `src/command/CommandCentre.tsx`, `src/interventions/RemediationView.tsx`
  - `src/player/StagePanel.tsx`, `src/lab/ExecutionStatus.tsx`, `src/timeline/Timeline.tsx`
  - `src/App.tsx`, `src/styles.css`
  - `tools/blender/build_assets.py`, `public/assets/*.glb`
  - `eslint.config.js` (React Compiler purity rules off for `src/scene` only), `playwright.config.ts`, `index.html`
  - `tests/e2e/p4-warning-visual.spec.ts` (pinned warning colour updated to the new token)

## Limitations

- The **60 FPS target is met on both GPUs at 1600×900, 60 Hz**. At this scene size both adapters are far below
  budget, so these numbers do not show how the profiles would separate on a heavier scene or a high-DPI display.
- **Water is a visual encoding, not a simulation.** Its speed is relative within a timeline, not a velocity.
- **The 72 h scenario has flow for only two pipes** (Core provides no more), so most of its water is drawn still,
  by design.
- **The leak position is the pipe midpoint.** Core models the leak on the pipe, not at a surveyed point.
- **No tank level** (no tank geometry from Core). **No elbows or tees** (straight schematic pipes).
- **The intro and camera focus are skipped** when animation is off or reduced motion is set.
- **In-app browser panes** that run in the background may show a stale first frame until the next interaction.
  Real Chrome draws immediately; the screenshots above come from real Chrome.
- **Live Core proxy errors in the console:** without the optional proxy, the health probe logs a 502 or connection
  error. This is expected, and the app shows Live as unavailable.
