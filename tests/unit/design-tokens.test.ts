import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { COLORS, STATES } from "../../src/scene/palette";

describe("design tokens", () => {
  it("CSS meaning colours equal the 3D palette (one meaning, one colour)", () => {
    const css = fs.readFileSync("src/styles.css", "utf8");
    const v = (name: string) => new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`).exec(css)?.[1];
    expect([v("observed"), v("model"), v("truth"), v("ok"), v("fail")]).toEqual([
      COLORS.observed,
      COLORS.model,
      COLORS.truth,
      COLORS.ok,
      COLORS.fail,
    ]);
  });
  it("green and red mean only a Core-simulated outcome; magenta only simulator truth", () => {
    for (const [k, s] of Object.entries(STATES)) {
      if (s.color === COLORS.ok) expect(k).toBe("resolved");
      if (s.color === COLORS.fail) expect(k).toBe("unresolved");
      if (s.color === COLORS.truth) expect(k).toBe("injected");
    }
  });
});
