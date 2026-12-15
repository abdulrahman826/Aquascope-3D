# Runbook

AquaScope Main (the sibling repository `aquascope`) produces every package this app shows and serves the live sessions.
The authoritative contract is Main's `docs/integration/AQUASCOPE_CONTRACT_2.0.md`; the end-to-end operating guide is Main's
`AQUASCOPE_INTEGRATION_GUIDE.md` and `AQUASCOPE_DEMO_RUNBOOK.md`.

## Run with AquaScope Main (live)

```
# terminal 1 — AquaScope Main (loopback only)
cd ..\aquascope\backend
.venv\Scripts\python -m aquascope.serve --port 8077

# terminal 2 — AquaScope 3D
npm install
npm run build
npm run preview          # http://localhost:4173 ; /api is proxied to http://127.0.0.1:8077
```

`AQUASCOPE_MAIN_URL` changes where `npm run dev` / `npm run preview` proxy `/api`. Without Main the app works offline
from the shipped Scenario Library and the Operator Exercise; live actions say Main is not running and simulate nothing.
The facilitator reveal key is in Main's `backend/data/live/reveal_key.txt` (or `AQUASCOPE_REVEAL_KEY`).

## Regenerate the exercise package (AquaScope Main's exporter)

```
cd ..\aquascope\backend
.venv\Scripts\python scripts\export_package.py export --inputs ..\private\incident-c.inputs.json --out ..\..\Aquascope-3D\packages\incident-c --replace
```

Then put the printed `operator_root` and `reveal_commitment` on the `incident-c` line of `registry/ROOTS.txt`.
`private/incident-c.inputs.json` (git-ignored, also copied to this repo's `private/`) holds the true spec and the nonce;
the same inputs re-export byte-identical packages. How the incident was chosen: `docs/EXERCISE_REPLACEMENT.md`.

## Regenerate the Scenario Library (AquaScope Main's exporter, about 65 s)

```
cd ..\aquascope\backend
.venv\Scripts\python scripts\export_package.py library --out ..\..\Aquascope-3D\library
```

Writes 98 contract-2.0 packages (`library/packages/<key>/{operator,reveal}`; the reveal includes Main's remediation
runs), `library/manifest.json` and `library/ROOT.txt` (embedded in the build). Rebuild the app afterwards.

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
npm run test:joint   # REAL AquaScope Main (started and stopped by the tests on 127.0.0.1:8079) + this build
npm run corpus       # regenerates the Python corpus, then checks the TypeScript implementation against it
node scripts/perf-live.mjs high docs/perf/live-high.json 16   # live-journey performance (preview + Main running)
```

`npm run test:e2e` intercepts `/api/live` in a few tests to simulate Main being absent or failing (labelled SYNTHETIC in
the specs); every real-Main behaviour is tested by `npm run test:joint`.

## Run a session (facilitator mode)

```
npm install
npm run build
npm run preview          # http://localhost:4173
```

1. **Load.** The app fetches the operator package (`packages/incident-c/operator/*`, deployed with the build) and verifies
   it against the registry embedded in the build (L0–L4). A rejected package shows its failed check and nothing else.
2. **Start.** The facilitator types `RESET incident-c` and starts a session. This is a deliberate-action guard, not
   authentication. Any previous session record is archived in `localStorage` (`aquascope3d.archive.v1`) first.
3. **Operator.** Diagnosis → Investigation → Measurement → Confirmation → Decision. The 3D view, inspector and the 72 h
   telemetry timeline are available throughout. Lock one of Act now / Investigate, then act / Abstain.
4. **Reveal.** After the lock a file input appears. The facilitator selects **all 7** files from
   `packages/incident-c/reveal/` (kept outside the build, git-ignored). They are verified against the commitment fixed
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
