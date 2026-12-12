# Manual rehearsal: facilitator reveal with the real Windows Chrome file dialog

Automated tests set files with Playwright `setInputFiles`, which bypasses the native dialog. This checklist covers what
only a person can check. Record each result as PASS / FAIL / NOT TESTED; nothing here counts as passed until done by hand.

## Setup

1. `npm ci`, `npm run build`, `npm run preview`, then open <http://localhost:4173> in desktop **Google Chrome on Windows**.
2. Have File Explorer open at `packages\primary-leak\reveal\` (local only; git-ignored). It must contain exactly these 7
   files: `counterfactuals.json`, `evaluation.json`, `link.json`, `manifest.core.json`, `manifest.json`, `truth.json`,
   `verification.json`.
3. Open DevTools → Application → Local Storage → `http://localhost:4173` to watch `aquascope3d.session.v1`.
4. Start a session (`RESET primary-leak`), go to _5 Decision_, choose any option, _Lock decision_ → _Confirm lock_.
   The badge "DECISION LOCKED: …" appears and the file input labelled **Reveal files** is shown.

## Cases

| #   | Action in the native dialog                                                                                                                                                                       | Expected                                                                                                                                                              | Result |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| 1   | Click **Choose Files**. Check the dialog's file-type filter.                                                                                                                                      | Dialog opens; filter shows JSON (`.json`) files; switching the filter to _All files_ is possible.                                                                     |        |
| 2   | Press **Cancel** (or Esc) without selecting.                                                                                                                                                      | Nothing changes: still locked, no "Reveal rejected" box, no new event in `aquascope3d.session.v1` (events end with `locked`).                                         |        |
| 3   | Select **6 of the 7** files (leave out `truth.json`) with Ctrl+click, then Open.                                                                                                                  | "Reveal rejected." box names `truth.json` as missing; badge still "DECISION LOCKED"; a `reveal_failed` event is appended.                                             |        |
| 4   | Navigate to `packages\primary-leak\operator\`, select all 7 operator files, Open.                                                                                                                 | Rejected (wrong file set / not the committed reveal); still locked.                                                                                                   |        |
| 5   | Extra file: copy the reveal folder to `%TEMP%\reveal-extra`, add a copy of `link.json` renamed `notes.json`, select all 8 there.                                                                  | Rejected: unexpected file name `notes.json`; still locked.                                                                                                            |        |
| 6   | Duplicate: one dialog cannot return two files with the same name (names in a folder are unique), so a duplicate cannot be produced natively. Confirm by trying to Ctrl+click the same file twice. | Only one copy is selected. (Duplicates supplied programmatically are rejected: automated test `p4-reveal-edges`.)                                                     |        |
| 7   | After any failure (3–5): open the dialog again, select exactly the 7 reveal files (Ctrl+A in the folder), Open.                                                                                   | "Commitment verified." box, SIMULATOR VIEW banner, true fault, three outcomes; your decision column marked "your decision".                                           |        |
| 8   | Click **Create Trust Receipt**, then **Download Trust Receipt**; save it.                                                                                                                         | File `trust-receipt-primary-leak-<8 hex>.json` downloads. In PowerShell: `(Get-FileHash <file> -Algorithm SHA256).Hash.ToLower()` equals the SHA-256 shown on screen. |        |
| 9   | Reload the page (F5).                                                                                                                                                                             | Back to "DECISION LOCKED" with the same choice; truth no longer shown; the file input is shown again; events now include `restored`.                                  |        |
| 10  | Repeat 7 after the reload.                                                                                                                                                                        | Reveal succeeds again; outcomes identical to before.                                                                                                                  |        |
| 11  | Keyboard only: Tab to **Reveal files**, press Space/Enter.                                                                                                                                        | The native dialog opens.                                                                                                                                              |        |

## Record

Chrome version (`chrome://version`): ………… Windows version: ………… Tester: ………… Date: …………
