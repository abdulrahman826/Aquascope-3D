/** Client for AquaScope Main's live session API (contract 2.0 §9), reached same-origin at /api through the Vite
 * dev/preview proxy. Nothing is computed here: every engineering value comes from Main. Every failure is a MainError
 * with an explicit kind, so the UI can say exactly what went wrong and never shows an invented result. */

export type MainErrorKind =
  | "unavailable" // Main is not reachable (not started, or stopped)
  | "timeout" // Main did not answer within the client's limit
  | "invalid_response" // Main answered with something that is not the contract
  | "restarted" // Main restarted: the session and its results no longer exist
  | "expired" // the session expired or was deleted on Main
  | "http"; // Main refused the request (validation, state, security); message is Main's

export class MainError extends Error {
  constructor(
    readonly kind: MainErrorKind,
    message: string,
    readonly status: number | null = null,
    readonly code: string | null = null,
  ) {
    super(message);
  }
}

export type MainHealth = { status: "ok"; instance_id: string; started_utc: string; contract: string };
export type Step = { name: string; seconds: number };
export type SessionState =
  | "simulating"
  | "observed"
  | "decision_ready"
  | "decided"
  | "verified"
  | "failed"
  | "timeout"
  | "cancelled"
  | "expired";
export type SupportedIntervention = { kind: string; target: string | null };
export type SessionStatus = {
  session_id: string;
  instance_id: string;
  state: SessionState;
  job: { name: string; deadline_s: number } | null;
  steps: Step[];
  error: { code: string; message: string; stage: string | null } | null;
  request: { mismatch: number; pressure_noise: number; created_utc: string };
  expires_in_s: number;
  available: { observation: boolean; operator_package: boolean; outcome: boolean; reveal: boolean };
  truth_commitment: { alg: "sha256"; value: string; construction: string } | null;
  decision: {
    action: "approve" | "reject" | "abstain";
    intervention: SupportedIntervention;
    at_utc: string;
    main_decision: string;
  } | null;
  supported_interventions: SupportedIntervention[] | null;
};
export type SessionHandle = { id: string; token: string; instanceId: string };
export type SessionRequest = {
  event_class: string;
  location?: string | null;
  severity?: number;
  start_time?: number;
  mismatch?: number;
};
export type Files = Record<string, string>;

const TERMINAL: SessionState[] = ["failed", "timeout", "cancelled", "expired"];
export const isTerminal = (s: SessionState) => TERMINAL.includes(s);

type Fetch = typeof fetch;

async function call(
  path: string,
  init: RequestInit & { timeoutMs?: number } = {},
  f: Fetch = fetch,
): Promise<unknown> {
  let r: Response;
  try {
    r = await f(path, {
      cache: "no-store",
      ...init,
      signal: init.signal ?? AbortSignal.timeout(init.timeoutMs ?? 15_000),
    });
  } catch (e) {
    const name = (e as Error).name;
    if (name === "TimeoutError") throw new MainError("timeout", "AquaScope Main did not answer in time");
    if (name === "AbortError") throw e;
    throw new MainError("unavailable", "AquaScope Main cannot be reached (is it running?)");
  }
  let body: unknown;
  try {
    body = await r.json();
  } catch {
    // a proxy error page or an empty body: not Main's JSON contract
    if (r.status >= 500 || r.status === 404)
      throw new MainError("unavailable", `AquaScope Main is not answering (HTTP ${r.status})`, r.status);
    throw new MainError("invalid_response", `Main answered HTTP ${r.status} without JSON`, r.status);
  }
  if (!r.ok) {
    const err = (body as { error?: { code?: string; message?: string } })?.error;
    if (!err?.message) {
      if (r.status >= 500)
        throw new MainError("unavailable", `AquaScope Main is not answering (HTTP ${r.status})`, r.status);
      throw new MainError(
        "invalid_response",
        `Main answered HTTP ${r.status} without an error message`,
        r.status,
      );
    }
    throw new MainError(
      err.code === "session_not_found" ? "expired" : "http",
      err.message,
      r.status,
      err.code ?? null,
    );
  }
  return body;
}

const json = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body ?? {}),
});
const auth = (h: SessionHandle, init: RequestInit = {}): RequestInit => ({
  ...init,
  headers: { ...(init.headers as Record<string, string>), authorization: `Bearer ${h.token}` },
});

function need(cond: unknown, what: string): asserts cond {
  if (!cond) throw new MainError("invalid_response", `Main's response is not the contract: ${what}`);
}

export async function mainHealth(f: Fetch = fetch): Promise<MainHealth | null> {
  try {
    const h = (await call("api/live/health", { timeoutMs: 3000 }, f)) as MainHealth;
    return h?.status === "ok" && typeof h.instance_id === "string" ? h : null;
  } catch {
    return null;
  }
}

export async function mainCapabilities(f: Fetch = fetch): Promise<unknown> {
  return call("api/live/capabilities", {}, f);
}

function checkStatus(s: unknown): SessionStatus {
  const x = s as SessionStatus;
  need(x && typeof x.session_id === "string" && typeof x.state === "string", "session status");
  need(Array.isArray(x.steps) && typeof x.available === "object", "session status fields");
  return x;
}

export async function createSession(req: SessionRequest, f: Fetch = fetch): Promise<SessionHandle> {
  const r = (await call("api/live/sessions", json(req), f)) as {
    session_id?: string;
    session_token?: string;
    instance_id?: string;
  };
  need(r?.session_id && r.session_token && r.instance_id, "session creation");
  return { id: r.session_id, token: r.session_token, instanceId: r.instance_id };
}

export async function sessionStatus(h: SessionHandle, f: Fetch = fetch): Promise<SessionStatus> {
  try {
    return checkStatus(await call(`api/live/sessions/${h.id}`, auth(h), f));
  } catch (e) {
    if (e instanceof MainError && e.kind === "expired") {
      const now = await mainHealth(f);
      if (now && now.instance_id !== h.instanceId)
        throw new MainError("restarted", "AquaScope Main restarted: this session and its results are gone");
    }
    throw e;
  }
}

async function files(path: string, h: SessionHandle, f: Fetch): Promise<Files> {
  const r = (await call(path, auth(h), f)) as { files?: Files };
  need(r?.files && Object.values(r.files).every((v) => typeof v === "string"), "files");
  return r.files;
}
export const getObservation = (h: SessionHandle, f: Fetch = fetch) =>
  files(`api/live/sessions/${h.id}/observation`, h, f);
export const getOperatorPackage = (h: SessionHandle, f: Fetch = fetch) =>
  files(`api/live/sessions/${h.id}/operator`, h, f);

export async function investigate(h: SessionHandle, f: Fetch = fetch): Promise<void> {
  await call(`api/live/sessions/${h.id}/investigate`, auth(h, json({})), f);
}
export async function operatorConfirm(
  h: SessionHandle,
  body: { event_class: string; location: string | null; operator_id: string; note: string },
  f: Fetch = fetch,
): Promise<void> {
  await call(`api/live/sessions/${h.id}/operator-confirmation`, auth(h, json(body)), f);
}
export async function decide(
  h: SessionHandle,
  body:
    { action: "approve"; intervention: { kind: string; target: string } } | { action: "reject" | "abstain" },
  f: Fetch = fetch,
): Promise<void> {
  await call(`api/live/sessions/${h.id}/decision`, auth(h, json(body)), f);
}
export async function getOutcome(h: SessionHandle, f: Fetch = fetch): Promise<unknown> {
  return call(`api/live/sessions/${h.id}/outcome`, auth(h), f);
}
export async function reveal(
  h: SessionHandle,
  key: string,
  f: Fetch = fetch,
): Promise<{ files: Files; truth_nonce: string }> {
  const init = auth(h, json({}));
  (init.headers as Record<string, string>)["x-aquascope-reveal-key"] = key;
  const r = (await call(`api/live/sessions/${h.id}/reveal`, init, f)) as {
    files?: Files;
    truth_nonce?: string;
  };
  need(r?.files && typeof r.truth_nonce === "string", "reveal");
  return { files: r.files, truth_nonce: r.truth_nonce };
}
export async function deleteSession(h: SessionHandle, f: Fetch = fetch): Promise<void> {
  try {
    await call(`api/live/sessions/${h.id}`, auth(h, { method: "DELETE" }), f);
  } catch (e) {
    if (!(e instanceof MainError && e.kind === "expired")) throw e; // already gone is fine
  }
}

/** Polls a session until `done` holds (or a terminal state). Backs off from 250 ms to 1 s. Stops on abort. */
export async function waitFor(
  h: SessionHandle,
  done: (s: SessionStatus) => boolean,
  opts: { onStatus?: (s: SessionStatus) => void; signal?: AbortSignal; limitS?: number; f?: Fetch } = {},
): Promise<SessionStatus> {
  const t0 = Date.now();
  let delay = 250;
  for (;;) {
    if (opts.signal?.aborted) throw new DOMException("aborted", "AbortError");
    const s = await sessionStatus(h, opts.f);
    opts.onStatus?.(s);
    if (isTerminal(s.state))
      throw new MainError(
        s.state === "expired" ? "expired" : s.state === "timeout" ? "timeout" : "http",
        s.error?.message ?? `the session ended (${s.state})`,
        null,
        s.error?.code ?? s.state,
      );
    if (s.job === null && done(s)) return s;
    if ((Date.now() - t0) / 1000 > (opts.limitS ?? 180))
      throw new MainError(
        "timeout",
        "Main is still working after the client's limit; the run is treated as failed",
      );
    await new Promise((ok) => setTimeout(ok, delay));
    delay = Math.min(1000, delay * 1.5);
  }
}

/** sha256(utf8) as hex, using WebCrypto. */
export async function sha256Text(s: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Checks the revealed truth against the commitment Main published right after the simulation (before the decision). */
export async function truthMatchesCommitment(
  truthJson: string,
  nonce: string,
  commitment: string,
): Promise<boolean> {
  const inner = await sha256Text(truthJson);
  return (await sha256Text(`aquascope.truth.v1:${nonce}:${inner}`)) === commitment;
}
