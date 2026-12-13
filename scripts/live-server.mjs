// Local-only live proxy to the isolated AquaScope Core copy. Off unless started explicitly:
//   AQUASCOPE_CORE_COPY=C:/Users/you/aquascope-core-copy node scripts/live-server.mjs
// Binds 127.0.0.1 only. One Core job at a time. Every request is validated against the capabilities Core exported
// into library/manifest.json; every result is validated by the app before use. Never calls the original Core repo.
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validateIntervention, validateSpec } from "./live-validate.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const COPY = process.env.AQUASCOPE_CORE_COPY;
const PORT = Number(process.env.AQUASCOPE_LIVE_PORT ?? 8787);
const TIMEOUT_MS = Number(process.env.AQUASCOPE_LIVE_TIMEOUT_MS ?? 240_000);
const PY = process.env.AQUASCOPE_PY ?? "py";
if (!COPY || !fs.existsSync(path.join(COPY, "backend", ".venv"))) {
  console.error(
    "Set AQUASCOPE_CORE_COPY to the isolated Core copy (with backend/.venv). Live mode stays off.",
  );
  process.exit(2);
}
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "library", "manifest.json"), "utf8"));
const CAP = manifest.capabilities;

const jobs = new Map();
let busy = null;

function startJob(kind, cmd, args) {
  const id = crypto.randomUUID();
  const job = {
    id,
    kind,
    state: "running",
    steps: [],
    started: Date.now(),
    error: null,
    out: [],
    stderr: "",
  };
  jobs.set(id, job);
  busy = id;
  const child = spawn(cmd, args, { cwd: ROOT, windowsHide: true });
  const timer = setTimeout(() => {
    job.state = "timeout";
    job.error = `Core did not finish within ${TIMEOUT_MS / 1000} s`;
    child.kill();
  }, TIMEOUT_MS);
  child.stdout.on("data", (d) => job.out.push(d));
  child.stderr.on("data", (d) => {
    job.stderr = (job.stderr + d).slice(-20000);
    for (const m of String(d).matchAll(/^STEP (.+) ([0-9.]+)$/gm))
      job.steps.push({ name: m[1], seconds: Number(m[2]) });
  });
  child.on("close", (code) => {
    clearTimeout(timer);
    busy = null;
    job.seconds = (Date.now() - job.started) / 1000;
    if (job.state === "timeout") return;
    if (code !== 0) {
      job.state = "failed";
      job.error = `Core runner exited with ${code}: ${job.stderr.split("\n").filter(Boolean).slice(-3).join(" | ")}`;
      return;
    }
    job.state = "done";
  });
  return job;
}

const send = (res, code, body, type = "application/json") => {
  res.writeHead(code, { "content-type": type, "cache-control": "no-store" });
  res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
};
const readBody = (req) =>
  new Promise((ok, bad) => {
    let s = "";
    req.on("data", (d) => {
      s += d;
      if (s.length > 10_000) bad(new Error("body too large"));
    });
    req.on("end", () => {
      try {
        ok(JSON.parse(s || "null"));
      } catch {
        bad(new Error("body is not JSON"));
      }
    });
  });

const BUILDER = path.join(ROOT, "tools", "core-export", "build_library.py");
const RUNNER = path.join(ROOT, "tools", "core-export", "scenario_runner.py");

http
  .createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://127.0.0.1");
      if (req.method === "GET" && url.pathname === "/live/health")
        return send(res, 200, {
          enabled: true,
          busy: busy !== null,
          core_commit: manifest.aquascope_commit,
          timeout_s: TIMEOUT_MS / 1000,
        });
      if (req.method === "POST" && (url.pathname === "/live/run" || url.pathname === "/live/remediate")) {
        if (busy) return send(res, 409, { error: "Core is already running a job; wait for it to finish" });
        const body = await readBody(req);
        let args;
        if (url.pathname === "/live/run") {
          const spec = validateSpec(body, CAP);
          // the same Core run's full hydraulic state (every pipe's flow) is written beside the package
          const simOut = path.join(os.tmpdir(), `aquascope-live-sim-${crypto.randomUUID()}.json`);
          args = ["-3.12", "-I", BUILDER, COPY, "--live", JSON.stringify(spec), "--sim-out", simOut];
          const job = startJob("run", PY, args);
          job.simOut = simOut;
          return send(res, 202, { job: job.id, spec });
        }
        // the scenario is re-created from its spec (Core is deterministic in the seed), then the approved intervention runs
        const spec = validateSpec(body?.spec, CAP, { keepSeed: true });
        const iv = validateIntervention(body?.intervention);
        args = [
          "-B",
          RUNNER,
          path.join(COPY, "backend"),
          "remediate",
          JSON.stringify(spec),
          JSON.stringify(iv),
        ];
        const job = startJob("remediate", path.join(COPY, "backend", ".venv", "Scripts", "python.exe"), args);
        return send(res, 202, { job: job.id });
      }
      const m = /^\/live\/job\/([0-9a-f-]{36})(\/result|\/sim)?$/.exec(url.pathname);
      if (req.method === "GET" && m) {
        const job = jobs.get(m[1]);
        if (!job) return send(res, 404, { error: "unknown job" });
        if (!m[2]) {
          const pub = {
            id: job.id,
            kind: job.kind,
            state: job.state,
            steps: job.steps,
            started: job.started,
            seconds: job.seconds,
            error: job.error,
          };
          return send(res, 200, pub);
        }
        if (job.state !== "done") return send(res, 409, { error: `job is ${job.state}` });
        if (m[2] === "/sim") {
          if (!job.simOut || !fs.existsSync(job.simOut))
            return send(res, 404, { error: "no simulation state" });
          return send(res, 200, fs.readFileSync(job.simOut));
        }
        return send(res, 200, Buffer.concat(job.out));
      }
      send(res, 404, { error: "not found" });
    } catch (e) {
      send(res, 400, { error: e.message });
    }
  })
  .listen(PORT, "127.0.0.1", () => console.log(`AquaScope live proxy on http://127.0.0.1:${PORT} → ${COPY}`));
