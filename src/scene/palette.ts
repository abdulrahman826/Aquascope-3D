/** Visual grammar (Blueprint v0.3.1 §5): observed = solid cyan instruments, model output = translucent amber,
 * simulator truth = magenta inside the SIMULATOR VIEW frame only. Visual-only values. */
export const COLORS = {
  pipe: "#6b7c8c",
  pipeHover: "#a9b9c8",
  selected: "#ffffff",
  junction: "#8fa0b0",
  reservoir: "#3d6f99",
  tank: "#5a8fb0",
  pump: "#c9ced4",
  observed: "#4fc3e8",
  model: "#e0a030",
  truth: "#e0567a",
  ground: "#1b232c",
} as const;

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
