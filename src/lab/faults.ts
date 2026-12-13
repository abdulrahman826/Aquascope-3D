/** Plain-language names for Core's scenario classes. Every class here is one Core's ScenarioSpec accepts. */
export const FAULTS: Record<string, { label: string; where: string; what: string }> = {
  abrupt_leak: {
    label: "Abrupt leak",
    where: "pipe",
    what: "A leak that opens suddenly at the start time (Core: emitter on the pipe).",
  },
  incipient_leak: {
    label: "Growing leak",
    where: "pipe",
    what: "A leak that grows over a ramp of several hours (Core: incipient leak).",
  },
  sensor_bias: {
    label: "Sensor bias",
    where: "pressure sensor",
    what: "The sensor reads a constant offset; the water network itself is unchanged.",
  },
  sensor_drift: {
    label: "Sensor drift",
    where: "pressure sensor",
    what: "The sensor reading drifts away over time; the network is unchanged.",
  },
  sensor_noise: {
    label: "Sensor noise",
    where: "pressure sensor",
    what: "The sensor reading becomes much noisier; the network is unchanged.",
  },
  sensor_stuck: {
    label: "Stuck sensor",
    where: "pressure sensor",
    what: "The sensor freezes at its last value; the network is unchanged.",
  },
  pump_disturbance: {
    label: "Pump slowdown",
    where: "pump",
    what: "The pump runs slower than normal (Core: reduced relative speed).",
  },
  demand_anomaly: {
    label: "Demand surge",
    where: "junction",
    what: "Water use at one junction rises above its normal pattern.",
  },
  valve_disturbance: {
    label: "Pipe throttling",
    where: "pipe",
    what: "Extra head loss on a pipe, Core's stand-in for a partly closed valve. Net1 has no modelled valves: this is not a real valve.",
  },
  normal: {
    label: "Normal operation",
    where: "none",
    what: "No fault: Core simulates the network as normal, with model mismatch and sensor noise.",
  },
};

/** Stated so nobody assumes them: Core has no scenario class for these. */
export const UNSUPPORTED = [
  "Tank or reservoir faults",
  "Flow-meter faults (Core's sensor faults apply to pressure sensors only)",
  "Two or more simultaneous faults",
  "Real valve operations (Net1 has no modelled valves)",
];

export const SEVERITY_TEXT: Record<string, string> = {
  low: "low (0.2)",
  medium: "medium (0.5)",
  high: "high (0.8)",
  faint: "faint (0.02), model mismatch 0.15",
  none: "not applicable",
  custom: "custom",
};

export const CATEGORY_TEXT: Record<string, string> = {
  straightforward: "Straightforward",
  ambiguous: "Ambiguous: Core's diagnosis splits between explanations",
  abstention: "Abstention: Core reports insufficient evidence",
  difficult: "Difficult: faint fault under large model mismatch",
  normal: "Normal operation",
};
