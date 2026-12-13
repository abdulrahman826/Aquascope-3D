/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

function git(cmd: string): string | null {
  try {
    return execSync(`git ${cmd}`, { stdio: ["ignore", "pipe", "ignore"] })
      .toString()
      .trim();
  } catch {
    return null;
  }
}
const commit = git("rev-parse HEAD") ?? "uncommitted";
const dirty = commit === "uncommitted" || (git("status --porcelain") ?? "x") !== "";

const SAFE = /^(manifest\.core\.json|[a-z0-9][a-z0-9_-]{0,62}(\.json)?)$/;
const PKG_DIR = path.resolve("packages");
const LIB_DIR = path.resolve("library");
const LIB_SAFE = /^(manifest\.json|(scenarios|sim)\/[a-z0-9-]{1,80}\.json)$/;
/** library/manifest.json + library/scenarios/*.json (Core-generated Scenario Library) + library/sim/*.json (Core's
 * full hydraulic state per scenario), served and emitted as-is. */
const libraryFiles = () =>
  fs.existsSync(path.join(LIB_DIR, "manifest.json"))
    ? [
        "manifest.json",
        ...fs.readdirSync(path.join(LIB_DIR, "scenarios")).map((f) => `scenarios/${f}`),
        ...(fs.existsSync(path.join(LIB_DIR, "sim"))
          ? fs.readdirSync(path.join(LIB_DIR, "sim")).map((f) => `sim/${f}`)
          : []),
      ]
        .filter((f) => LIB_SAFE.test(f))
        .map((f) => ({ rel: f, abs: path.join(LIB_DIR, f) }))
    : [];

/** Serves/emits packages/<id>/operator/* only. Reveal folders are never served or emitted. */
function operatorPackages(): Plugin {
  const operatorFiles = () =>
    fs.existsSync(PKG_DIR)
      ? fs.readdirSync(PKG_DIR).flatMap((id) => {
          const dir = path.join(PKG_DIR, id, "operator");
          return SAFE.test(id) && fs.existsSync(dir)
            ? fs
                .readdirSync(dir)
                .filter((f) => SAFE.test(f))
                .map((f) => ({ id, f, abs: path.join(dir, f) }))
            : [];
        })
      : [];
  return {
    name: "aquascope-operator-packages",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const lib = /^\/library\/([^?]+)/.exec(req.url ?? "");
        if (lib) {
          const f = libraryFiles().find((x) => x.rel === lib[1]);
          if (!f) {
            res.statusCode = 404;
            return res.end();
          }
          res.setHeader("content-type", "application/json");
          return res.end(fs.readFileSync(f.abs));
        }
        const m = /^\/packages\/([^/?]+)\/([^/?]+)\/([^/?]+)/.exec(req.url ?? "");
        if (!m) return next();
        const hit = m[2] === "operator" && operatorFiles().find((x) => x.id === m[1] && x.f === m[3]);
        if (!hit) {
          res.statusCode = 404;
          return res.end();
        }
        res.setHeader("content-type", "application/json");
        res.end(fs.readFileSync(hit.abs));
      });
    },
    generateBundle() {
      for (const { rel, abs } of libraryFiles())
        this.emitFile({ type: "asset", fileName: `library/${rel}`, source: fs.readFileSync(abs) });
      for (const { id, f, abs } of operatorFiles())
        this.emitFile({
          type: "asset",
          fileName: `packages/${id}/operator/${f}`,
          source: fs.readFileSync(abs),
        });
    },
  };
}

export default defineConfig({
  plugins: [react(), operatorPackages()],
  appType: "mpa", // no SPA fallback: unknown URLs (e.g. reveal paths) return 404
  define: { __APP_COMMIT__: JSON.stringify(commit), __APP_DIRTY__: JSON.stringify(dirty) },
  // /live is the optional local proxy to the isolated Core copy (scripts/live-server.mjs); absent → library mode only
  server: {
    fs: { deny: ["**/reveal/**", "**/private/**", ".env", ".env.*"] },
    proxy: { "/live": "http://127.0.0.1:8787" },
  },
  preview: { proxy: { "/live": "http://127.0.0.1:8787" } },
  build: { assetsInlineLimit: 0, chunkSizeWarningLimit: 2000 },
  test: { include: ["tests/unit/**/*.test.ts"], environment: "node", testTimeout: 60000 },
});
