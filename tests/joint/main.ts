/* Starts and stops a REAL AquaScope Main for the joint tests: its own port, its own temporary live directory (audit log,
 * no reveal key file) and a known facilitator key, so a test can stop and restart Main for real. */
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const MAIN_PORT = 8079;
export const MAIN_URL = `http://127.0.0.1:${MAIN_PORT}`;
export const REVEAL_KEY = "joint-test-facilitator-key-0123456789";
const MAIN_DIR = path.resolve(process.env.AQUASCOPE_MAIN_DIR ?? "../aquascope");
const PY = path.join(
  MAIN_DIR,
  "backend",
  ".venv",
  process.platform === "win32" ? "Scripts/python.exe" : "bin/python",
);

let proc: ChildProcess | null = null;
export const liveDir = fs.mkdtempSync(path.join(os.tmpdir(), "aquascope-joint-live-"));

export async function health(): Promise<{ instance_id: string } | null> {
  try {
    const r = await fetch(`${MAIN_URL}/api/live/health`, { signal: AbortSignal.timeout(2000) });
    return r.ok ? ((await r.json()) as { instance_id: string }) : null;
  } catch {
    return null;
  }
}

export async function startMain(): Promise<string> {
  if (!fs.existsSync(PY))
    throw new Error(`AquaScope Main's Python not found at ${PY} (set AQUASCOPE_MAIN_DIR)`);
  proc = spawn(PY, ["-m", "aquascope.serve", "--port", String(MAIN_PORT)], {
    cwd: path.join(MAIN_DIR, "backend"),
    env: { ...process.env, AQUASCOPE_REVEAL_KEY: REVEAL_KEY, AQUASCOPE_LIVE_DIR: liveDir },
    stdio: ["ignore", "ignore", "pipe"],
    windowsHide: true,
  });
  let err = "";
  proc.stderr?.on("data", (d) => (err = (err + String(d)).slice(-4000)));
  for (let i = 0; i < 120; i++) {
    const h = await health();
    if (h) return h.instance_id;
    if (proc.exitCode !== null) throw new Error(`Main exited (${proc.exitCode}): ${err}`);
    await new Promise((ok) => setTimeout(ok, 500));
  }
  throw new Error(`Main did not become healthy: ${err}`);
}

export async function stopMain(): Promise<void> {
  if (!proc) return;
  const p = proc;
  proc = null;
  p.kill();
  for (let i = 0; i < 40 && (await health()); i++) await new Promise((ok) => setTimeout(ok, 250));
}

/** Calls Main directly (not through the app) to compare what the UI shows with what Main returned. */
export async function mainGet(pathname: string, token: string, extra: Record<string, string> = {}) {
  const r = await fetch(`${MAIN_URL}${pathname}`, {
    headers: { authorization: `Bearer ${token}`, ...extra },
  });
  return { status: r.status, json: (await r.json()) as Record<string, unknown> };
}
