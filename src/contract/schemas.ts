import Ajv2020, { type ValidateFunction } from "ajv/dist/2020";
import operatorCore from "../../schemas/operator-core.schema.json";
import revealCore from "../../schemas/reveal-core.schema.json";
import revealLink from "../../schemas/reveal-link.schema.json";
import volatile from "../../schemas/volatile.schema.json";
import section from "../../schemas/section.schema.json";
import network from "../../schemas/sections/network.schema.json";
import observed from "../../schemas/sections/observed.schema.json";
import nominal from "../../schemas/sections/nominal.schema.json";
import decisions from "../../schemas/sections/decisions.schema.json";
import measurement from "../../schemas/sections/measurement.schema.json";
import truth from "../../schemas/sections/truth.schema.json";
import verification from "../../schemas/sections/verification.schema.json";
import counterfactuals from "../../schemas/sections/counterfactuals.schema.json";
import evaluation from "../../schemas/sections/evaluation.schema.json";
import remediation from "../../schemas/sections/remediation.schema.json";
import sessionRecord from "../../schemas/session-record.schema.json";
import trustReceipt from "../../schemas/trust-receipt.schema.json";

const ajv = new Ajv2020({ allErrors: true, strict: true, allowUnionTypes: true });
const c = (s: object) => ajv.compile(s);

export const SUPPORTED_MAJOR = 2;
export const validators = {
  operatorCore: c(operatorCore),
  revealCore: c(revealCore),
  revealLink: c(revealLink),
  volatile: c(volatile),
  section: c(section),
  sessionRecord: c(sessionRecord),
  trustReceipt: c(trustReceipt),
};
export const sectionData: Record<string, ValidateFunction> = {
  network: c(network),
  observed: c(observed),
  nominal: c(nominal),
  decisions: c(decisions),
  measurement: c(measurement),
  truth: c(truth),
  verification: c(verification),
  counterfactuals: c(counterfactuals),
  evaluation: c(evaluation),
  remediation: c(remediation),
};
export const OPERATOR_SECTIONS = ["network", "observed", "nominal", "decisions", "measurement"] as const;
export const REVEAL_SECTIONS = ["truth", "verification", "counterfactuals", "evaluation"] as const;
/** Contract 2.0: recorded packages (the Scenario Library) may add Main's remediation runs to the reveal. */
export const OPTIONAL_REVEAL_SECTIONS = ["remediation"] as const;

export function errorsOf(v: ValidateFunction): string {
  return (v.errors ?? []).map((e) => `${e.instancePath || "/"} ${e.message ?? ""}`).join("; ");
}
