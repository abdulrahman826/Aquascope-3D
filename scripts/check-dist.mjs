// Fails the build if anything from a reveal package could ship with the app (Blueprint v0.3.1 §3).
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REVEAL_ONLY_NAMES = new Set([
  "link.json",
  "truth.json",
  "verification.json",
  "counterfactuals.json",
  "evaluation.json",
  "remediation.json",
]);

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
}
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");

export function checkDist(distDir, packagesDir) {
  const problems = [];
  const files = walk(distDir);
  const revealFiles = fs.existsSync(packagesDir)
    ? fs.readdirSync(packagesDir).flatMap((id) => {
        const d = path.join(packagesDir, id, "reveal");
        return fs.existsSync(d) ? walk(d) : [];
      })
    : [];
  const revealHashes = new Set(revealFiles.map((f) => sha(fs.readFileSync(f))));
  const secrets = [];
  for (const f of revealFiles.filter((f) => path.basename(f) === "truth.json")) {
    const sid = JSON.parse(fs.readFileSync(f, "utf8"))?.data?.scenario_id;
    if (typeof sid === "string" && sid.length > 3) secrets.push(sid);
  }
  for (const f of files) {
    const rel = path.relative(distDir, f).split(path.sep);
    // The Scenario Library (library/packages/<key>/reveal/) is a published demonstration set whose truth the app
    // shows on request; it is the ONLY place a reveal path may ship. Exercise packages never ship their reveal.
    const libraryReveal =
      rel[0] === "library" && rel[1] === "packages" && rel[3] === "reveal" && rel.length === 5;
    if (rel.includes("reveal") && !libraryReveal) problems.push(`reveal path in build: ${rel.join("/")}`);
    if (rel[0] === "packages" && rel[2] !== "operator")
      problems.push(`non-operator package path: ${rel.join("/")}`);
    if (REVEAL_ONLY_NAMES.has(rel.at(-1)) && !libraryReveal)
      problems.push(`reveal-only file name in build: ${rel.join("/")}`);
    const bytes = fs.readFileSync(f);
    if (revealHashes.has(sha(bytes))) problems.push(`reveal file bytes found in build: ${rel.join("/")}`);
    const text = bytes.toString("latin1");
    for (const s of secrets)
      if (text.includes(s)) problems.push(`reveal-only scenario_id found in ${rel.join("/")}`);
  }
  return { problems, checkedFiles: files.length, revealFilesKnown: revealFiles.length };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const r = checkDist(path.resolve("dist"), path.resolve("packages"));
  if (r.problems.length) {
    console.error("check-dist FAILED:\n  " + r.problems.join("\n  "));
    process.exit(1);
  }
  console.log(
    `check-dist OK: ${r.checkedFiles} build files, compared against ${r.revealFilesKnown} local reveal files` +
      (r.revealFilesKnown
        ? ""
        : " (none present locally: byte/scenario_id comparison not possible, name/path rules applied)"),
  );
}
