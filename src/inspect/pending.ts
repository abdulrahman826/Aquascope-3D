import type { ComponentRef } from "../domain/types";

/** One-shot hand-over of a selection from the pipe inspector to the network twin (module state, never persisted). */
let pending: ComponentRef | null = null;
export const requestTwinSelection = (r: ComponentRef) => {
  pending = r;
};
export const takeTwinSelection = (): ComponentRef | null => {
  const r = pending;
  pending = null;
  return r;
};
