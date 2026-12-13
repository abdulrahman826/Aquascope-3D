import { describe, expect, it } from "vitest";
import { NEGLIGIBLE_L_S, waterState } from "../../src/scene/pipes";

describe("water state from Core flow (never invented)", () => {
  it("no entry or null = no data, drawn still", () => {
    expect(waterState(undefined, false, 10)).toEqual({ state: "nodata", speed: 0 });
    expect(waterState(null, false, 10)).toEqual({ state: "nodata", speed: 0 });
    expect(waterState(Number.NaN, false, 10)).toEqual({ state: "nodata", speed: 0 });
  });
  it("negligible flow is still; zero is data, not missing", () => {
    expect(waterState(0, false, 10)).toEqual({ state: "flow", speed: 0 });
    expect(waterState(NEGLIGIBLE_L_S / 2, false, 10).speed).toBe(0);
  });
  it("direction from the sign (reverse flow moves backwards), size from the magnitude, capped", () => {
    expect(waterState(10, false, 10).speed).toBe(1);
    expect(waterState(-2.5, false, 10).speed).toBeCloseTo(-0.5);
    expect(waterState(40, false, 10).speed).toBe(1);
  });
  it("a closed pipe shows standing water whatever the flow", () => {
    expect(waterState(5, true, 10)).toEqual({ state: "closed", speed: 0 });
  });
});
