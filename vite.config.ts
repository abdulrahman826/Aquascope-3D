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
  server: { fs: { deny: ["**/reveal/**", "**/private/**", ".env", ".env.*"] } },
  build: { assetsInlineLimit: 0, chunkSizeWarningLimit: 2000 },
  test: { include: ["tests/unit/**/*.test.ts"], environment: "node", testTimeout: 60000 },
});
