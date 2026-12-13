import type { ComponentType } from "react";
import {
  FlowMeterPlaceholder,
  JunctionPlaceholder,
  PressureSensorPlaceholder,
  PumpPlaceholder,
  ReservoirPlaceholder,
  TankPlaceholder,
} from "./placeholders";
import { glbArchetype } from "./glb";

/** Asset registry: archetypes keyed by component KIND only (never by AquaScope IDs). Replacing a placeholder with a
 * Blender GLB (P5+) changes this table only; domain refs, layout and scene code stay as they are. */
export type ArchetypeKind = "junction" | "reservoir" | "tank" | "pump" | "pressure_sensor" | "flow_meter";
export type ArchetypeProps = { tint: string; emphasis: "none" | "hover" | "selected" | "related" };
export type Archetype = {
  kind: ArchetypeKind;
  /** "blender": public/assets/<kind>.glb built by tools/blender/build_assets.py, placeholder as fallback */
  source: "placeholder" | "blender";
  version: string;
  component: ComponentType<ArchetypeProps>;
};

const url = (kind: ArchetypeKind) => `${import.meta.env.BASE_URL}assets/${kind}.glb`;
export const ASSET_URLS = (
  ["junction", "reservoir", "tank", "pump", "pressure_sensor", "flow_meter"] as const
).map(url);

const asset = (kind: ArchetypeKind, P: ComponentType<ArchetypeProps>): Archetype => ({
  kind,
  source: "blender",
  version: "1",
  component: glbArchetype(url(kind), P),
});

export const ARCHETYPES: Record<ArchetypeKind, Archetype> = {
  junction: asset("junction", JunctionPlaceholder),
  reservoir: asset("reservoir", ReservoirPlaceholder),
  tank: asset("tank", TankPlaceholder),
  pump: asset("pump", PumpPlaceholder),
  pressure_sensor: asset("pressure_sensor", PressureSensorPlaceholder),
  flow_meter: asset("flow_meter", FlowMeterPlaceholder),
};
