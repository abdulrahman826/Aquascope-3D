// Request validation for the live proxy (scripts/live-server.mjs). Limits come from Core's exported capabilities.
import crypto from "node:crypto";

export const LIVE_SEED_MIN = 9_000_000;

/** Returns a Core ScenarioSpec or throws with the reason. Same limits as Core's ScenarioSpec (exported, not guessed). */
export function validateSpec(b, cap, { keepSeed = false } = {}) {
  const need = (c, m) => {
    if (!c) throw new Error(m);
  };
  need(b && typeof b === "object" && !Array.isArray(b), "body must be a JSON object");
  const allowed = [
    "event_class",
    "location",
    "severity",
    "mismatch",
    "start_time",
    ...(keepSeed ? ["seed", "pressure_noise"] : []),
  ];
  const extra = Object.keys(b).filter((k) => !allowed.includes(k));
  need(extra.length === 0, `unsupported field(s): ${extra.join(", ")}`);
  need(cap.classes.includes(b.event_class), `unsupported fault type ${JSON.stringify(b.event_class)}`);
  const locs = cap.valid_locations[b.event_class];
  const num = (k, [lo, hi]) => {
    need(typeof b[k] === "number" && Number.isFinite(b[k]), `${k} must be a number`);
    need(b[k] >= lo && b[k] <= hi, `${k} must be within [${lo}, ${hi}]`);
  };
  num("severity", cap.ranges.severity);
  num("mismatch", cap.ranges.mismatch);
  if (b.event_class === "normal") need(b.location == null, "normal operation has no location");
  else
    need(
      locs.includes(b.location),
      `location ${JSON.stringify(b.location)} is not valid for ${b.event_class}`,
    );
  if (b.start_time != null) {
    num("start_time", cap.ranges.start_time_s);
    need(
      b.start_time % cap.ranges.start_time_step_s === 0,
      `start_time must be a multiple of ${cap.ranges.start_time_step_s} s`,
    );
  }
  // live seeds live in their own range (9,000,000+): never the library's 8M range, the exercise's 7M range or Core's data
  if (keepSeed) {
    need(
      Number.isInteger(b.seed) && b.seed >= LIVE_SEED_MIN && b.seed < LIVE_SEED_MIN + 1_000_000,
      "seed is not a live-mode seed",
    );
    need(b.pressure_noise === undefined || b.pressure_noise === 0.1, "pressure_noise is fixed at 0.1 m");
  }
  const seed = keepSeed ? b.seed : LIVE_SEED_MIN + crypto.randomInt(0, 1_000_000);
  return {
    event_class: b.event_class,
    seed,
    severity: b.severity,
    mismatch: b.mismatch,
    pressure_noise: 0.1,
    ...(b.location != null ? { location: b.location } : {}),
    ...(b.start_time != null ? { start_time: b.start_time } : {}),
  };
}
export function validateIntervention(iv) {
  const ok =
    iv &&
    ["none", "isolate_pipe", "restore_valve", "restore_pump"].includes(iv.kind) &&
    (iv.kind === "none"
      ? iv.target === null
      : typeof iv.target === "string" && /^[0-9A-Za-z_-]{1,16}$/.test(iv.target));
  if (!ok) throw new Error("invalid intervention");
  return { kind: iv.kind, target: iv.target };
}
