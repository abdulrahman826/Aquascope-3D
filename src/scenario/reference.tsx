import { createContext, useContext } from "react";
import type { VerifiedOperator } from "../contract/verify";
import type { Network } from "../domain/types";
import { simFromNominal, type SimState } from "./sim";

/** Main's reference network and its nominal model (the normal network, every pipe and junction), taken from the
 * verified Operator Exercise package that ships with the app. Used whenever no scenario or live session supplies its
 * own copy, e.g. the twin's home view. Works offline. */
export type Reference = { network: Network; nominal: SimState | null; error: string | null };

const R = createContext<Reference | null>(null);
export const ReferenceProvider = R.Provider;
export function useReference(): Reference {
  const r = useContext(R);
  if (!r) throw new Error("useReference outside ReferenceProvider");
  return r;
}

export function referenceFrom(v: VerifiedOperator): Reference {
  const inc = v.incident;
  try {
    return {
      network: inc.network,
      nominal: simFromNominal(v.sections.nominal, inc.network, inc.time_s),
      error: null,
    };
  } catch (e) {
    return { network: inc.network, nominal: null, error: (e as Error).message };
  }
}
