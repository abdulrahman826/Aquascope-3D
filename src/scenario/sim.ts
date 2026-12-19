import SIM_ROOT_TXT from "../../library/sim/ROOT.txt?raw";
import { parseCanonical } from "../contract/canonical";
import { sha256Hex } from "../contract/sha256";
import { linkRef, nodeRef, type ComponentRef, type Provenance } from "../domain/types";

/** Core's full clean hydraulic state for one 72 h scenario (or Core's nominal model): every pipe and the pump, every
 * junction. Produced by tools/core-export from aquascope.simulation.hydraulic_run, the same run as the package's
 * hidden state (checked at export). A simulation, never telemetry: what sensors saw is in the scenario package. */
export type SimState = {
  key: string;
  kind: "simulator_truth" | "model_output";
  time_s: number[];
  flow: Map<ComponentRef, number[]>;
  pressure: Map<ComponentRef, number[]>;
  prov: Provenance;
};
type SimManifest = {
  aquascope_commit: string;
  library_manifest_sha256: string;
  files: { file: string; key: string; sha256: string; bytes: number }[];
};

export const SIM_ROOT = SIM_ROOT_TXT.trim();
type Fetcher = (url: string) => Promise<Response>;
const get = async (f: Fetcher, url: string) => {
  const r = await f(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
};

export async function loadSimManifest(f: Fetcher = fetch, root = SIM_ROOT): Promise<SimManifest> {
  const b = await get(f, "library/sim/manifest.json");
  const h = await sha256Hex(b);
  if (h !== root)
    throw new Error(`simulation manifest ${h.slice(0, 12)}… is not the one built into this app`);
  return parseCanonical(b) as SimManifest;
}

/* eslint-disable @typescript-eslint/no-explicit-any -- parsed JSON is checked field by field below */
/** Checks one sidecar against the scenario it belongs to; throws with the reason instead of drawing doubtful data. */
export function parseSim(
  doc: any,
  expect: { key: string; time_s: number[]; links: string[]; junctions: string[]; commit: string },
): SimState {
  const need = (c: unknown, m: string) => {
    if (!c) throw new Error(`simulation ${expect.key}: ${m}`);
  };
  need(doc?.schema === "aquascope.sim" && /^1\./.test(doc.schema_version), "unsupported schema");
  need(doc.key === expect.key, `file is for ${doc.key}`);
  need(doc.aquascope_commit === expect.commit, "from another Core commit");
  need(
    doc.units?.flow === "L/s" && (doc.units?.pressure === "m" || doc.units?.pressure === "psi"),
    "unexpected units",
  );
  need(
    doc.time_s.length === expect.time_s.length &&
      doc.time_s.every((t: number, i: number) => t === expect.time_s[i]),
    "time axis differs from the scenario's",
  );
  const flow = new Map<ComponentRef, number[]>();
  for (const id of expect.links) {
    const v = doc.flow_L_s[id];
    need(
      Array.isArray(v) && v.length === doc.time_s.length && v.every(Number.isFinite),
      `no flow for link ${id}`,
    );
    flow.set(linkRef(id), v);
  }
  const pressure = new Map<ComponentRef, number[]>();
  for (const id of expect.junctions) {
    const v = doc.pressure_m[id];
    need(Array.isArray(v) && v.length === doc.time_s.length, `no pressure for junction ${id}`);
    pressure.set(nodeRef(id), v);
  }
  return {
    key: doc.key,
    kind: doc.classification === "model_output" ? "model_output" : "simulator_truth",
    time_s: doc.time_s,
    flow,
    pressure,
    prov: { section: `sim/${doc.key}`, pointer: "/flow_L_s", source: doc.function },
  };
}

export async function verifySimBytes(
  bytes: Uint8Array,
  expect: Parameters<typeof parseSim>[1],
  entry?: { sha256: string; bytes: number },
): Promise<SimState> {
  if (entry) {
    const h = await sha256Hex(bytes);
    if (h !== entry.sha256 || bytes.length !== entry.bytes)
      throw new Error(`simulation ${expect.key}: bytes differ from the simulation manifest`);
  }
  return parseSim(parseCanonical(bytes), expect);
}

export async function loadLibrarySim(
  m: SimManifest,
  expect: Parameters<typeof parseSim>[1],
  f: Fetcher = fetch,
): Promise<SimState> {
  const e = m.files.find((x) => x.key === expect.key);
  if (!e) throw new Error(`no simulation file for ${expect.key}`);
  return verifySimBytes(await get(f, `library/sim/${e.file}`), expect, e);
}

/** Visual speed scale for one state: its largest |flow| over the whole run, so the same flow always looks the same. */
export const maxAbs = (s: SimState) => Math.max(0, ...[...s.flow.values()].flatMap((v) => v.map(Math.abs)));
