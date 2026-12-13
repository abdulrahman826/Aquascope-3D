/** Visual grammar (Blueprint v0.3.1 §5): observed = solid cyan instruments, model output = translucent amber,
 * simulator truth = magenta inside the SIMULATOR VIEW frame only. Visual-only values. */
export const COLORS = {
  pipe: "#6b7c8c",
  pipeHover: "#a9b9c8",
  selected: "#ffffff",
  junction: "#8d9aa6",
  reservoir: "#6f7d89",
  tank: "#7c90a1",
  pump: "#4f6f88",
  observed: "#56c2e0",
  model: "#d9a23a",
  truth: "#d95a7e",
  ok: "#58b07a",
  fail: "#df574c",
  ground: "#1b232c",
} as const;

/** Component states (docs/DESIGN_SYSTEM.md). Colour carries meaning only: cyan = observed/measured, amber = model/AI,
 * magenta = simulator truth (after reveal), green/red = verified resolved/unresolved by a Core simulation. */
export const STATES = {
  normal: { color: COLORS.pipe, mark: "solid", label: "Normal" },
  suspected: { color: COLORS.model, mark: "outline", label: "Suspected by AquaScope" },
  injected: { color: COLORS.truth, mark: "solid", label: "Injected fault (shown after reveal)" },
  measuring: { color: COLORS.observed, mark: "pulse", label: "Simulated measurement" },
  proposed: { color: COLORS.model, mark: "dashed", label: "Proposed intervention" },
  applied: { color: COLORS.model, mark: "solid", label: "Applied intervention" },
  resolved: { color: COLORS.ok, mark: "solid", label: "Resolved (Core simulation)" },
  unresolved: { color: COLORS.fail, mark: "solid", label: "Unresolved (Core simulation)" },
} as const;
export type ComponentState = keyof typeof STATES;

/** Diverging colour for a residual (observed − Core nominal model), in metres. Visual only. */
export function residualColor(r: number | null, range = 6): string {
  if (r === null) return "#555f69";
  const t = Math.max(-1, Math.min(1, r / range));
  const mix = (a: number[], b: number[], k: number) => a.map((x, i) => Math.round(x + (b[i]! - x) * k));
  const grey = [120, 132, 144],
    low = [235, 125, 60],
    high = [80, 190, 230];
  const c = t < 0 ? mix(grey, low, -t) : mix(grey, high, t);
  return `rgb(${c.join(",")})`;
}

/** Neutral sequential scale for Core-simulated magnitudes (pressure, |flow|) in the remediation view. No hue meaning. */
export function magnitudeColor(t: number | null): string {
  if (t === null || !Number.isFinite(t)) return "#555f69";
  const k = Math.max(0, Math.min(1, t));
  const a = [58, 70, 82],
    b = [222, 234, 245];
  return `rgb(${a.map((x, i) => Math.round(x + (b[i]! - x) * k)).join(",")})`;
}
export const CLOSED_LINK = "#20262c";

/** Emphasis glow on a component's tinted part: [emissive colour, intensity]. Restrained; no bloom. */
export const EMPHASIS = {
  none: ["#000000", 0],
  hover: ["#2c3e4c", 0.8],
  selected: ["#4fb8d8", 0.45],
  related: ["#1b4a5c", 0.6],
} as const;
