# AquaScope 3D — Blueprint v0.3.1 (development contract, approved for P0–P4)

## 1. Locked decisions

- One-way integration: **AquaScope Core → versioned scenario package → AquaScope 3D**. Core owns simulation, diagnosis and
  engineering truth. AquaScope 3D imports, validates, normalises and visualises. It never writes to Core and does not need
  Core at run time.
- `tools/extract-interim/` is a temporary producer (isolated, pinned Core copy). The app never imports it. It is retired when
  Core ships its own exporter that passes L0–L5.
- Stack: Vite + React 19 + TypeScript (strict), three / React Three Fiber / drei, ajv (JSON Schema 2020-12), SVG charts,
  Vitest, Playwright on the installed Chrome.
- Identity: `ComponentRef = node:<id> | link:<id>` (reservoir `node:9` ≠ pump `link:9`). Derived components (e.g. the
  remediation simulator's `leak_pipe_<id>`) are flagged derived and never drawn as topology.
- Diagnosis class probability ≠ investigation pair probability; never merged. The K-way posterior is shown only as Core's text.
- Missing values stay `null`. Units are mandatory. The 72 h scenario timeline and the 0–96 h remediation timeline are never combined.
- Twin comparison excluded (G3). No flow animation on the scenario timeline (G4). No valves (Net1 has none).
- Placeholders first; Blender (P5+) replaces them through `src/scene/registry.ts` only.
- Signatures out of scope: integrity only, never authenticity.

## 2. Package format and integrity

**AquaScope Canonical JSON Profile** — _based on_ RFC 8785, stricter; not a claim of full RFC 8785 compliance:
UTF-8, no BOM, no whitespace, no trailing newline; printable-ASCII keys sorted bytewise, no duplicates; escape only `"`, `\`
and U+0000–U+001F (`\b\f\n\r\t`, else lowercase `\u00xx`); no lone surrogates; numbers in JavaScript `JSON.stringify` form,
**every number |x| ≤ 2^53−1**, `-0` → `0`, no NaN/Infinity. The verifier hashes the received bytes, then requires
re-encoding to reproduce them exactly (this also rejects duplicate keys, which `JSON.parse` silently collapses).

**Paths:** section names `^[a-z0-9][a-z0-9_-]{0,62}\.json$`, flat; reserved names (`manifest.core.json`, `manifest.json`,
`link.json`) and Windows device names rejected; the supplied file set must equal manifest files + listed sections exactly.

**Commitment (no circular step):**

1. `RP` = reveal `manifest.core.json` = canonical `{schema, schema_version, package_id, nonce, sections:[{file,sha256,bytes}] sorted}`; `C = SHA256(RP)`.
2. `OC` = operator `manifest.core.json`, containing operator sections and `reveal_commitment = C`; `R_op = SHA256(OC)`.
3. `L` = reveal `link.json` = `{package_id, operator_root: R_op, reveal_commitment: C}` — not part of RP.
4. Registry line `package_id R_op C`, embedded in the app build (`registry/ROOTS.txt`).

**Nonce:** 32 random bytes, once per package, kept with the private export inputs. _The nonce is not encryption. It only
prevents guessing the truth from the published commitment._

**What the registry protects against:** accidental or unregistered changes relative to this build. It does **not**
establish authenticity: anyone who can change both packages and the app build can change both.

## 3. Verification levels

- **L0 Bytes** — operator root in the embedded registry; file sizes; section hashes and byte lengths.
- **L1 Manifest** — schema id; unknown major version refused; canonical bytes.
- **L2 Sections** — JSON Schema per section.
- **L3 Redaction** — no truth keys/records in operator data, no fault-type-prefixed scenario IDs, no reveal file names.
- **L4 Meaning** — all refs resolve; series lengths match; probabilities in [0,1]; measurement node is a candidate; stages consistent.
- **L5 Reveal (after lock)** — exact file set; `SHA256(reveal core) = C`; sections match; `link.operator_root = R_op`; IDs consistent.

## 4. Facilitator mode

Reveal files are never deployed (build check + 404 test). After the lock, one `<input type="file" multiple accept=".json">`
(rendered only when LOCKED) accepts the reveal files. Failure → REVEAL_FAILED (still locked, retry allowed). Reveal files are
not persisted; after reload they must be supplied again. Automated tests use `setInputFiles`, which bypasses the native
dialog; a manual rehearsal with the real Chrome dialog is required separately.

> "Truth separation is enforced by the application and verified by tests: the app never requests reveal files before the
> decision is locked, and the reveal is checked against a commitment made beforehand. It is not access control. In
> facilitator mode reveal files are not deployed; whoever holds them can read them."

## 5. Decision lock

- **In-session guarantee (tested):** no transition from LOCKED / REVEALING / REVEALED / REVEAL_FAILED back to operator mode.
- **Persistence (best effort):** record `{v, sessionId, packageId, operatorRoot, choice, lockedAt, events[]}` in localStorage.
  Valid → restore. Invalid → recovery screen (raw record downloadable). None → facilitator start screen.
- Facilitator start/reset requires typing `RESET <package_id>` (a deliberate-action guard, **not authentication**). The previous
  record and receipt are archived before clearing.

> "The decision lock is enforced within a session by the application. Across reloads it is kept in browser storage, which
> is not tamper-proof: deliberate clearing or editing cannot be prevented without a trusted external record. This is not
> cryptographic or irreversible enforcement."

## 6. Trust Receipt

Canonical JSON with its own SHA-256; fields: package_id, Core commit + dirty, AquaScope 3D commit + dirty, operator_root,
reveal_commitment, session record and events, each verification check, each outcome value with section + JSON pointer.
Exact wording:

> "Integrity: the files received match the registry built into AquaScope 3D build `<app commit>`, and the reveal matches the
> commitment made before your decision. This detects accidental or unregistered changes. It does not prove who produced
> the package, that the diagnosis is correct, or that the simulation is physically valid."
> "Commit identifiers record which software versions were used. They do not prove authorship or physical validity."

Next to "Commitment verified": _"The reveal is the one fixed before your decision. This says nothing about whether the
simulation or diagnosis is physically correct."_ The local receipt archive is convenience storage, not durable evidence.

## 7. Engineering facts (verified against Core c569ccc)

- Act-now outcome from Core's `remediation.evaluate.TrueNetwork(spec).outcome(Intervention)`; equals `fresh_test_rows.csv`.
- Detector: 144 scores vs 145 samples (`score[i] ↔ time[i]`, i = 0…143; final sample unscored); day 1 never alarms.
- `hidden_state`: 9 junction pressures only. Measurement `warning` must be shown when present; `note` always shown.
- **G3 (unresolved Core issue):** leak and no-fault runs differ before the leak starts (up to 2.41 m at sensor 31; 2.42 m with
  a never-active leak node). Cause unknown; effect on diagnosis not established. Twin comparison excluded; pre-fault
  differences are never presented as leak effects.
- **G4:** the scenario simulation provides no all-pipe flows → no flow animation on the scenario timeline.

## 8. First vertical slice

Primary leak scenario only: load → verify → 3D network + inspector → replay → diagnosis → measurement → confirmation →
lock → facilitator reveal → truth, verification, three outcomes → receipt download → reload recovery.
Not included: Blender, live API, other scenarios, flow mode, illustrative effects, twin comparison, counterfactual engine.
