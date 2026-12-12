import type { ComponentType } from "react";
import {
  FlowMeterPlaceholder,
  JunctionPlaceholder,
  PressureSensorPlaceholder,
  PumpPlaceholder,
  ReservoirPlaceholder,
  TankPlaceholder,
} from "./placeholders";

/** Asset registry: archetypes keyed by component KIND only (never by AquaScope IDs). Replacing a placeholder with a
 * Blender GLB (P5+) changes this table only; domain refs, layout and scene code stay as they are. */
export type ArchetypeKind = "junction" | "reservoir" | "tank" | "pump" | "pressure_sensor" | "flow_meter";
export type ArchetypeProps = { tint: string; emphasis: "none" | "hover" | "selected" };
export type Archetype = {
  kind: ArchetypeKind;
  source: "placeholder";
  version: string;
  component: ComponentType<ArchetypeProps>;
};

export const ARCHETYPES: Record<ArchetypeKind, Archetype> = {
  junction: { kind: "junction", source: "placeholder", version: "0", component: JunctionPlaceholder },
  reservoir: { kind: "reservoir", source: "placeholder", version: "0", component: ReservoirPlaceholder },
  tank: { kind: "tank", source: "placeholder", version: "0", component: TankPlaceholder },
  pump: { kind: "pump", source: "placeholder", version: "0", component: PumpPlaceholder },
  pressure_sensor: {
    kind: "pressure_sensor",
    source: "placeholder",
    version: "0",
    component: PressureSensorPlaceholder,
  },
  flow_meter: { kind: "flow_meter", source: "placeholder", version: "0", component: FlowMeterPlaceholder },
};
