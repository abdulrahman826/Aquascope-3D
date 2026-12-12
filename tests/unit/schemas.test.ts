import { describe, expect, it } from "vitest";
import fs from "node:fs";
import {
  validators,
  sectionData,
  OPERATOR_SECTIONS,
  REVEAL_SECTIONS,
  errorsOf,
} from "../../src/contract/schemas";

const P = "packages/primary-leak";
const read = (p: string) => JSON.parse(fs.readFileSync(p, "utf8"));
const hasReveal = fs.existsSync(`${P}/reveal`);

describe("schemas accept the real exported package", () => {
  it("operator manifest, volatile wrapper and every operator section", () => {
    expect(
      validators.operatorCore(read(`${P}/operator/manifest.core.json`)),
      errorsOf(validators.operatorCore),
    ).toBe(true);
    expect(validators.volatile(read(`${P}/operator/manifest.json`))).toBe(true);
    for (const s of OPERATOR_SECTIONS) {
      const env = read(`${P}/operator/${s}.json`);
      expect(validators.section(env), errorsOf(validators.section)).toBe(true);
      expect(env.section).toBe(s);
      expect(sectionData[s]!(env.data), `${s}: ${errorsOf(sectionData[s]!)}`).toBe(true);
    }
  });
  it.runIf(hasReveal)("reveal core, link and every reveal section (local reveal present)", () => {
    expect(validators.revealCore(read(`${P}/reveal/manifest.core.json`))).toBe(true);
    expect(validators.revealLink(read(`${P}/reveal/link.json`))).toBe(true);
    for (const s of REVEAL_SECTIONS) {
      const env = read(`${P}/reveal/${s}.json`);
      expect(validators.section(env)).toBe(true);
      expect(sectionData[s]!(env.data), `${s}: ${errorsOf(sectionData[s]!)}`).toBe(true);
    }
  });
});

describe("schemas reject invalid documents", () => {
  const oc = () => read(`${P}/operator/manifest.core.json`);
  it("extra or missing manifest fields, bad hashes, bad file names", () => {
    expect(validators.operatorCore({ ...oc(), extra: 1 })).toBe(false);
    const noC = oc();
    delete noC.reveal_commitment;
    expect(validators.operatorCore(noC)).toBe(false);
    expect(
      validators.operatorCore({
        ...oc(),
        sections: [{ file: "../x.json", sha256: "0".repeat(64), bytes: 1 }],
      }),
    ).toBe(false);
    expect(
      validators.operatorCore({ ...oc(), sections: [{ file: "a.json", sha256: "XYZ", bytes: 1 }] }),
    ).toBe(false);
  });
  it("unknown visibility, unknown section, missing units", () => {
    const env = read(`${P}/operator/observed.json`);
    expect(validators.section({ ...env, visibility: "secret" })).toBe(false);
    expect(validators.section({ ...env, section: "audit" })).toBe(false);
    const d = structuredClone(env.data);
    delete d.units;
    expect(sectionData.observed!(d)).toBe(false);
  });
  it("probabilities outside [0,1] and wrong measurement warning type", () => {
    const dec = read(`${P}/operator/decisions.json`).data;
    dec.diagnosis.hypotheses[0].probability = 1.2;
    expect(sectionData.decisions!(dec)).toBe(false);
    const m = read(`${P}/operator/measurement.json`).data;
    m.measurement.warning = 3;
    expect(sectionData.measurement!(m)).toBe(false);
  });
});
