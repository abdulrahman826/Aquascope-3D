import type { ComponentRef, Provenance } from "../domain/types";

export function fmt(v: number | null | undefined, unit: string | null, digits = 2): string {
  if (v === null || v === undefined) return "not provided";
  return `${v.toFixed(digits)}${unit ? ` ${unit}` : ""}`;
}
export const hours = (s: number) => `${(s / 3600).toFixed(1)} h`;
export const clock = (s: number) => {
  const d = Math.floor(s / 86400),
    h = Math.floor((s % 86400) / 3600),
    m = Math.floor((s % 3600) / 60);
  return `day ${d + 1} ${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
};
export const refLabel = (r: ComponentRef | null) =>
  r === null ? "none" : r.replace("node:", "node ").replace("link:", "link ");
export const provText = (p: Provenance) => `${p.section}.json ${p.pointer} · ${p.source}`;
export const pct = (p: number) => `${(p * 100).toFixed(1)}%`;
export const yesNo = (b: boolean | null) => (b === null ? "not provided" : b ? "yes" : "no");
