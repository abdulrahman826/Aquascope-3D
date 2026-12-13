# Runbook

## Regenerate the exercise package (needs the isolated Core copy and its virtualenv; Core is not modified)

```
py -3.12 -I tools/extract-interim/extract.py export --inputs private/incident-b.inputs.json --core-repo C:/Users/rehan/aquascope-core-copy --core-python C:/Users/rehan/aquascope-core-copy/backend/.venv/Scripts/python.exe --out packages/incident-b --replace
py -3.12 -I tools/extract-interim/extract.py verify --package packages/incident-b --registry registry/ROOTS.txt
```

`private/incident-b.inputs.json` (git-ignored) holds the true spec and the nonce. Without it the same package cannot be
regenerated; a new `init` produces a new nonce, therefore new roots that must be re-registered in `registry/ROOTS.txt`.
`packages/*/reveal/` is git-ignored: real reveal files are never committed.

## Regenerate the Scenario Library (isolated Core copy; Core is not modified)

```
npm run library -- C:/Users/rehan/aquascope-core-copy --workers 4
```

Checks the copy is at c569ccc with unmodified source, runs `tools/core-export/scenario_runner.py` in the copy's own
virtualenv, and writes `library/scenarios/*.json`, `library/manifest.json` and `library/ROOT.txt` (the root embedded in
the build). Raw Core output is cached in `.cache/library-raw/` (git-ignored); delete it to force a full re-run
(about 4 minutes). Re-assembling the same raw results is byte-identical.

Then regenerate Core's full hydraulic state for every library scenario (about 10 s):

```
py -3.12 -I tools/core-export/build_library.py C:/Users/rehan/aquascope-core-copy --sim
```

Writes `library/sim/*.json`, `library/sim/manifest.json` and `library/sim/ROOT.txt`. Each file is Core's clean
hydraulic run (`aquascope.simulation.hydraulic_run`, called exactly as `run_scenario` calls it) and is refused unless its
pressures match the package's own hidden state. The scenario packages are not touched.

## Live Core (optional, local only)

```
$env:AQUASCOPE_CORE_COPY = "C:/Users/rehan/aquascope-core-copy"; npm run live
```

Starts `scripts/live-server.mjs` on 127.0.0.1:8787; `npm run dev` and `npm run preview` proxy `/live` to it. Without
it the app works offline from the library and the Live option is disabled. One job at a time; 240 s timeout
(`AQUASCOPE_LIVE_TIMEOUT_MS`); requests are validated against Core's exported capabilities, results by the app.
This is what **Introduce leak** uses (select a pipe in the Command Centre): one real Core run, about 15 s, returning the
scenario and its full hydraulic state. Without the proxy the dialog says Core is not running and offers Core's
pre-generated run for the same pipe and size.

## Rebuild the 3D component models (Blender, headless)

```
& "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" -b --factory-startup -P tools/blender/build_assets.py -- public/assets
```

Six GLBs (junction, reservoir, tank, pump, pressure sensor, flow meter; about 190 KB, 300–1,650 triangles each). Each
has a "Tint" material the app recolours from data and a neutral "Trim" material; no textures, no emission. If a GLB is
missing or fails to load, the placeholder from `src/scene/placeholders.tsx` is drawn instead.

## Measure performance and capture screenshots (real Chrome, real GPU)

With `npm run preview` running:

```
node scripts/perf.mjs high after-balanced balanced
node scripts/perf.mjs low after-low low
node scripts/screens.mjs
```

`high` / `low` pin Chrome to the discrete or integrated GPU; the JSON (renderer string, FPS, frame times, draw
calls, GPU objects per round) goes to `docs/perf/`. `ROUNDS=10` lengthens the scenario-navigation soak. Screenshots go
to `docs/screenshots/`. Results and their limits: `docs/VISUAL_REPORT.md`.

## Tests

```
npm run lint; npm run typecheck; npm test; npm run build; npm run test:e2e
py -3.12 -I tools/extract-interim/test_extract.py
npm run corpus   # regenerates the Python corpus, then checks the TypeScript implementation against it
```

## Run a session (facilitator mode)

```
npm install
npm run build
npm run preview          # http://localhost:4173
```

1. **Load.** The app fetches the operator package (`packages/incident-b/operator/*`, deployed with the build) and verifies
   it against the registry embedded in the build (L0–L4). A rejected package shows its failed check and nothing else.
2. **Start.** The facilitator types `RESET incident-b` and starts a session. This is a deliberate-action guard, not
   authentication. Any previous session record is archived in `localStorage` (`aquascope3d.archive.v1`) first.
3. **Operator.** Diagnosis → Investigation → Measurement → Confirmation → Decision. The 3D view, inspector and the 72 h
   telemetry timeline are available throughout. Lock one of Act now / Investigate, then act / Abstain.
4. **Reveal.** After the lock a file input appears. The facilitator selects **all 7** files from
   `packages/incident-b/reveal/` (kept outside the build, git-ignored). They are verified against the commitment fixed
   before the decision (L5). Wrong or missing files are rejected; the decision stays locked and the facilitator can retry.
   Reveal files are never stored; after a reload they must be selected again.
5. **Receipt.** In the simulator view, _Create Trust Receipt_, then _Download Trust Receipt_. The receipt is canonical
   JSON; its SHA-256 is shown. A copy is kept in the local archive (convenience only, not evidence).
6. **Reload.** A locked session restores as locked. A session record that is invalid or was edited opens the recovery
   screen; the raw record can be downloaded before the facilitator starts a new session.

To end a session after the lock: _Facilitator: end this session and start a new one_ (same `RESET` phrase).

## Not covered by automated tests

- The native Chrome file dialog. Playwright's `setInputFiles` bypasses it; rehearse once by hand: lock a decision, click
  the file input, select the 7 reveal files in the real dialog, confirm "Commitment verified".
- A measurement with a non-null Core `warning`: the primary package has none, so only the "no warning" branch runs in
  tests. The warning branch renders Core's text verbatim in a highlighted alert.
