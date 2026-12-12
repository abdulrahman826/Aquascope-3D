# AquaScope 3D design system (phase 1)

One meaning, one colour. Tokens live in `src/scene/palette.ts` (3D) and `src/styles.css` (`:root`). A unit test
(`tests/unit/design-tokens.test.ts`) fails if the two disagree.

## Meaning colours

| Token      | Colour    | Means                                                                   | Never used for                        |
| ---------- | --------- | ----------------------------------------------------------------------- | ------------------------------------- |
| `observed` | `#4fc3e8` | What Core's simulated instruments observe; simulated measurements       | Model output, truth                   |
| `model`    | `#e0a030` | AquaScope's output: hypotheses, recommendations, proposed interventions | Observations, verified outcomes       |
| `truth`    | `#e0567a` | Simulator truth: the injected fault, hidden state, after reveal only    | Anything shown before the reveal      |
| `ok`       | `#5bb37a` | Resolved, according to a Core simulation of the outcome                 | Package checks, styling, "AI is sure" |
| `fail`     | `#e05a4f` | Unresolved or failed, according to a Core simulation or a check         | Severity or alarm decoration          |

The base is graphite/midnight (`--bg #0e1318`, panels `#151c23`). Every value shown with a colour also has a text
label, so the meaning never depends on colour alone.

## Component states

| State      | Mark           | Colour  | Appears when                                            |
| ---------- | -------------- | ------- | ------------------------------------------------------- |
| normal     | solid, neutral | grey    | always                                                  |
| suspected  | outline        | amber   | Core's diagnosis or investigation names the component   |
| injected   | solid          | magenta | after "Reveal what was injected"                        |
| measuring  | pulse          | cyan    | Core's recommended simulated measurement is being shown |
| proposed   | dashed         | amber   | Core's plan proposes an intervention on the component   |
| applied    | solid          | amber   | the judge approved it and Core's simulation applied it  |
| resolved   | solid          | green   | Core's verification says the fault is resolved          |
| unresolved | solid          | red     | Core's verification says it is not                      |

Phase 1 shows the legend only. States attach to components once scenarios exist (phases 2–4).

## Layout

- The 3D twin is the hero: at least 65 % of the viewport with the side panel open (measured 68 % at 1440 × 900; e2e
  test), about 90 % with it hidden.
- Panels dock on the right and collapse ("Hide panel").
- Header: brand, the six experiences, build identity. Below it, the persistent scenario bar: scenario, mode, stage,
  Restart. It says "none yet" until a scenario exists, and never invents one.
- First visit: three onboarding cards with one primary action, "Create a fault". The cards are shown once per browser
  (`localStorage aquascope3d.onboarded.v1`).
- Navigation uses hash routes (`#/command`, `#/lab`, `#/investigation`, `#/interventions`, `#/evidence`,
  `#/exercise`). They work on static hosting and need no router dependency. Experiences not built yet are marked "soon".
  Their pages state the phase that builds them and show nothing simulated.
