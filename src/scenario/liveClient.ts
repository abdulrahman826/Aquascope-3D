import { errorsOf, sectionData } from "../contract/schemas";
import { linkRef, nodeRef, type Intervention } from "../domain/types";
import { normaliseRemediation, type RemRun } from "./remediation";

/** Client for scripts/live-server.mjs (same-origin /live proxy). Absent server → library mode only. */
export type Step = { name: string; seconds: number };
export type JobStatus = {
  id: string;
  kind: string;
  state: "running" | "done" | "failed" | "timeout";
  steps: Step[];
  error: string | null;
  seconds?: number;
};
export type LiveHealth = { enabled: true; busy: boolean; core_commit: string; timeout_s: number };

export async function liveHealth(f: typeof fetch = fetch): Promise<LiveHealth | null> {
  try {
    const r = await f("live/health", { cache: "no-store", signal: AbortSignal.timeout(3000) });
    if (!r.ok) return null;
    const j = await r.json();
    return j?.enabled === true ? j : null;
  } catch {
    return null;
  }
}

async function post(path: string, body: unknown): Promise<string> {
  const r = await fetch(path, {
    method: "POST",
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  const j = await r.json().catch(() => ({}));
  if (r.status !== 202) throw new Error(j.error ?? `live proxy answered HTTP ${r.status}`);
  return j.job;
}

/** Polls a job until it ends. Gives up (and says so) if the job outlives the proxy's own timeout plus a margin. */
async function waitJob(
  id: string,
  onStatus: (s: JobStatus) => void,
  limit_s: number,
): Promise<{ status: JobStatus; bytes: Uint8Array }> {
  const t0 = Date.now();
  for (;;) {
    await new Promise((ok) => setTimeout(ok, 1000));
    const r = await fetch(`live/job/${id}`, { cache: "no-store", signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw new Error(`job status HTTP ${r.status}`);
    const s: JobStatus = await r.json();
    onStatus(s);
    if (s.state === "done") {
      const b = await fetch(`live/job/${id}/result`, { cache: "no-store" });
      if (!b.ok) throw new Error(`job result HTTP ${b.status}`);
      return { status: s, bytes: new Uint8Array(await b.arrayBuffer()) };
    }
    if (s.state !== "running") throw new Error(s.error ?? `Core job ${s.state}`);
    if ((Date.now() - t0) / 1000 > limit_s + 15)
      throw new Error(`no result after ${limit_s + 15} s; treating the run as failed`);
  }
}

export type LiveSpec = {
  event_class: string;
  location: string | null;
  severity: number;
  mismatch: number;
  /** seconds; a multiple of Core's report step within Core's range. Absent = Core chooses from the seed. */
  start_time?: number;
};

/** Runs one scenario on the local Core copy. `sim` is the same run's full hydraulic state, or null if the proxy
 * returned none (older proxy): the caller then shows flow-meter data only. */
export async function liveRun(spec: LiveSpec, health: LiveHealth, onStatus: (s: JobStatus) => void) {
  const id = await post("live/run", { ...spec, location: spec.location ?? undefined });
  const done = await waitJob(id, onStatus, health.timeout_s);
  const r = await fetch(`live/job/${id}/sim`, { cache: "no-store" }).catch(() => null);
  const sim = r?.ok ? new Uint8Array(await r.arrayBuffer()) : null;
  return { ...done, sim };
}

/** Runs Core's remediation simulation for one approved intervention, now. Output is schema-checked and normalised. */
export async function liveRemediate(
  spec: Record<string, unknown>,
  iv: Intervention,
  health: LiveHealth,
  onStatus: (s: JobStatus) => void,
): Promise<{ run: RemRun; none: RemRun | null; status: JobStatus }> {
  const target = iv.target === null ? null : iv.target.replace(/^link:/, "");
  const { event_class, seed, severity, mismatch, pressure_noise, location, start_time } = spec;
  const id = await post("live/remediate", {
    spec: {
      event_class,
      seed,
      severity,
      mismatch,
      pressure_noise,
      location: location ?? undefined,
      start_time: start_time ?? undefined,
    },
    intervention: { kind: iv.kind, target },
  });
  const { status, bytes } = await waitJob(id, onStatus, health.timeout_s);
  const raw = JSON.parse(new TextDecoder().decode(bytes));
  const data = {
    decision_time_h: 72,
    horizon_h: 96,
    demand_model: "pressure-driven (EPANET PDA)",
    timeline: "remediation_96h",
    interventions: raw.remediation,
  };
  if (!sectionData.remediation!(data))
    throw new Error(`Core's live result failed validation: ${errorsOf(sectionData.remediation!)}`);
  const key = `${iv.kind}:${target}`;
  const ids = new Set<string>((raw.network?.links ?? []).map((l: { id: string }) => l.id));
  const runs = normaliseRemediation(data, nodeRef, linkRef, ids);
  const run = runs.get(key);
  if (!run) throw new Error(`Core's live result has no run for ${key}`);
  return { run, none: runs.get("none:null") ?? runs.get("none:None") ?? null, status };
}
