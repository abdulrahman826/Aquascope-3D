export const NAME = /^[a-z0-9][a-z0-9_-]{0,62}\.json$/;
export const RESERVED = new Set(["manifest.core.json", "manifest.json", "link.json"]);
const WINDOWS_DEVICES = new Set([
  "con",
  "prn",
  "aux",
  "nul",
  ...Array.from({ length: 9 }, (_, i) => `com${i + 1}`),
  ...Array.from({ length: 9 }, (_, i) => `lpt${i + 1}`),
]);
export const MAX_FILE_BYTES = 20 * 1024 * 1024;
export type Role = "operator" | "reveal";

/** Returns a problem description, or null if the section file names are acceptable. */
export function sectionNameProblem(files: string[]): string | null {
  const seen = new Set<string>();
  for (const f of files) {
    if (!NAME.test(f) || WINDOWS_DEVICES.has(f.split(".")[0]!))
      return `illegal file name ${JSON.stringify(f)}`;
    if (RESERVED.has(f)) return `reserved name used as a section: ${f}`;
    if (seen.has(f)) return `duplicate manifest entry ${f}`;
    seen.add(f);
  }
  return null;
}

/** The supplied names must equal manifest files + listed sections exactly. */
export function fileSetProblem(listed: string[], supplied: string[], role: Role): string | null {
  const p = sectionNameProblem(listed);
  if (p) return p;
  const allowed = new Set([
    ...listed,
    "manifest.core.json",
    "manifest.json",
    ...(role === "reveal" ? ["link.json"] : []),
  ]);
  if (new Set(supplied).size !== supplied.length) return "the same file was supplied twice";
  const extra = supplied.filter((s) => !allowed.has(s)).sort();
  const missing = [...allowed].filter((a) => !supplied.includes(a)).sort();
  if (extra.length) return `unexpected file(s): ${extra.join(", ")}`;
  if (missing.length) return `missing file(s): ${missing.join(", ")}`;
  return null;
}
