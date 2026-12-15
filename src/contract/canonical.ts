/** AquaScope Canonical JSON Profile (based on RFC 8785, stricter). Same algorithm as AquaScope Main's producer
 * (backend/aquascope/contract/canonical.py) and tools/corpus/canonical_ref.py; tests/fixtures/canonical-corpus.json proves it. */
export class CanonicalError extends Error {}

export const MAX_SAFE = 2 ** 53 - 1;
const KEY = /^[\x20-\x7e]+$/;
const LONE_SURROGATE = /[\ud800-\udfff]/;
const PAIRS = /[\ud800-\udbff][\udc00-\udfff]/g;

function encNumber(v: number): string {
  if (!Number.isFinite(v)) throw new CanonicalError("NaN/Infinity not allowed");
  if (Math.abs(v) > MAX_SAFE) throw new CanonicalError("magnitude above 2^53-1");
  return JSON.stringify(v); // shortest round-trip; -0 -> "0"
}
function encString(s: string): string {
  if (LONE_SURROGATE.test(s.replace(PAIRS, ""))) throw new CanonicalError("lone surrogate");
  return JSON.stringify(s); // escapes only " \ and U+0000-001F (short forms for \b\f\n\r\t)
}
function enc(v: unknown): string {
  if (v === null) return "null";
  if (v === true) return "true";
  if (v === false) return "false";
  if (typeof v === "number") return encNumber(v);
  if (typeof v === "string") return encString(v);
  if (Array.isArray(v)) return "[" + v.map(enc).join(",") + "]";
  if (typeof v === "object") {
    const keys = Object.keys(v as object);
    for (const k of keys) if (!KEY.test(k)) throw new CanonicalError(`bad key ${JSON.stringify(k)}`);
    // printable-ASCII keys: UTF-16 code-unit order == byte order
    return (
      "{" +
      keys
        .sort()
        .map((k) => encString(k) + ":" + enc((v as Record<string, unknown>)[k]))
        .join(",") +
      "}"
    );
  }
  throw new CanonicalError(`unsupported type ${typeof v}`);
}

export function encodeCanonical(v: unknown): Uint8Array {
  return new TextEncoder().encode(enc(v));
}

/** Parse bytes that must already be canonical. Rejects BOM, invalid UTF-8, any non-canonical form and duplicate keys
 * (JSON.parse keeps the last duplicate, so re-encoding cannot reproduce the received bytes). */
export function parseCanonical(bytes: Uint8Array): unknown {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf)
    throw new CanonicalError("byte-order mark");
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new CanonicalError("invalid UTF-8");
  }
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch (e) {
    throw new CanonicalError(`invalid JSON: ${(e as Error).message}`);
  }
  const again = encodeCanonical(v);
  if (again.length !== bytes.length || again.some((b, i) => b !== bytes[i]))
    throw new CanonicalError("not canonical (whitespace, key order, duplicate key, escaping or number form)");
  return v;
}
