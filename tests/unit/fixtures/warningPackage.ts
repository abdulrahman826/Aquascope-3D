import { readDir, repackOperator, PKG } from "../helpers";

/** Core's exact warning text (aquascope/investigation.py, Core c569ccc), issued when |z| > 3 for both predictions. */
export const CORE_WARNING =
  "Reading is more than 3 sigma from BOTH predictions: neither leading explanation fits; treat the diagnosis as unresolved and consider lower-ranked hypotheses.";

const logpdf = (x: number, mu: number, s: number) =>
  -0.5 * ((x - mu) / s) ** 2 - Math.log(s * Math.sqrt(2 * Math.PI));

/**
 * Synthetic operator package: the real primary-leak operator files, re-packed IN MEMORY with a measurement that fits
 * neither explanation, computed the way Core's measure() computes it. Never written to disk; packages/ is untouched.
 * Its registry is the in-memory one returned here, never the build's.
 */
export async function warningPackage(reading_m = 110.5) {
  return repackOperator(readDir(`${PKG}/operator`), (sec) => {
    const inv = sec["decisions.json"].data.investigation;
    const m = sec["measurement.json"].data.measurement;
    const s: number = inv.gauge_noise_std_m;
    const [h1, h2] = [m.predicted_h1_m as number, m.predicted_h2_m as number];
    const [p1prior, p2prior] = [m.posterior[0].probability || 0.5, m.posterior[1].probability || 0.5];
    const l1 = logpdf(reading_m, h1, s) + Math.log(Math.max(p1prior, 1e-9));
    const l2 = logpdf(reading_m, h2, s) + Math.log(Math.max(p2prior, 1e-9));
    const p1 = 1 / (1 + Math.exp(Math.max(-700, Math.min(700, l2 - l1))));
    const z = [(reading_m - h1) / s, (reading_m - h2) / s].map((x) => Math.round(x * 100) / 100);
    if (Math.min(Math.abs(z[0]!), Math.abs(z[1]!)) <= 3)
      throw new Error("fixture reading must be > 3 sigma from both");
    Object.assign(m, {
      reading_m,
      z_scores: z,
      consistent_with_a_hypothesis: false,
      warning: CORE_WARNING,
      posterior: [
        { description: m.posterior[0].description, probability: Math.round(p1 * 1e4) / 1e4 },
        { description: m.posterior[1].description, probability: Math.round((1 - p1) * 1e4) / 1e4 },
      ],
    });
  });
}
