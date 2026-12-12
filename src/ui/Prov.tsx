import type { Provenance } from "../domain/types";
import { provText } from "./format";

export function Prov({ p }: { p: Provenance }) {
  return (
    <div className="prov" title={provText(p)}>
      source: <code>{p.section}.json</code> <code>{p.pointer}</code> · {p.source}
    </div>
  );
}
