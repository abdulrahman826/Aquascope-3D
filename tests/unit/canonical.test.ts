import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { CanonicalError, encodeCanonical, parseCanonical } from "../../src/contract/canonical";

const corpus = JSON.parse(fs.readFileSync("tests/fixtures/canonical-corpus.json", "utf8")) as {
  numbers: number[];
  expected: (string | null)[];
  docs: string[];
  reject: Record<string, string>;
};
const hex = (h: string) => Uint8Array.from(Buffer.from(h, "hex"));
const td = new TextDecoder();

describe("AquaScope Canonical JSON Profile — TypeScript vs Python corpus", () => {
  it(`encodes ${corpus.numbers.length} numbers exactly like Python (incl. boundaries and rejections)`, () => {
    let rejected = 0;
    corpus.numbers.forEach((n, i) => {
      const exp = corpus.expected[i];
      if (exp === null) {
        expect(() => encodeCanonical(n), String(n)).toThrow(CanonicalError);
        rejected++;
      } else expect(td.decode(encodeCanonical(n)), String(n)).toBe(exp);
    });
    expect(rejected).toBeGreaterThan(1000);
  });
  it(`accepts ${corpus.docs.length} Python-encoded documents byte-for-byte and re-encodes them identically`, () => {
    for (const h of corpus.docs) {
      const b = hex(h);
      expect(Buffer.from(encodeCanonical(parseCanonical(b))).equals(Buffer.from(b))).toBe(true);
    }
  });
  for (const [name, h] of Object.entries(corpus.reject))
    it(`rejects malformed input: ${name}`, () =>
      expect(() => parseCanonical(hex(h))).toThrow(CanonicalError));
});

describe("numeric boundaries", () => {
  const s = (v: unknown) => td.decode(encodeCanonical(v));
  it("accepts ±(2^53−1) and rejects anything larger in magnitude", () => {
    expect(s(2 ** 53 - 1)).toBe("9007199254740991");
    expect(s(-(2 ** 53 - 1))).toBe("-9007199254740991");
    for (const v of [2 ** 53, -(2 ** 53), 1e21, Number.MAX_VALUE]) expect(() => s(v)).toThrow(CanonicalError);
  });
  it("writes -0 as 0, rejects NaN and Infinity, keeps null (never 0)", () => {
    expect(s(-0)).toBe("0");
    expect(s({ a: null })).toBe('{"a":null}');
    for (const v of [NaN, Infinity, -Infinity]) expect(() => s(v)).toThrow(CanonicalError);
  });
  it("uses ECMAScript exponent thresholds", () => {
    expect(s(1e-7)).toBe("1e-7");
    expect(s(1e-6)).toBe("0.000001");
    expect(s(5e-324)).toBe("5e-324");
  });
});

describe("duplicate keys are rejected before any parsed value is used", () => {
  it("rejects top-level, nested and escaped-equivalent duplicates even with equal values", () => {
    for (const t of [
      '{"a":1,"a":1}',
      '{"a":1,"a":2}',
      '{"x":{"k":1,"k":2}}',
      '{"a":1,"\\u0061":1}',
      '[{"a":1,"a":1}]',
    ])
      expect(() => parseCanonical(new TextEncoder().encode(t)), t).toThrow(CanonicalError);
  });
});
