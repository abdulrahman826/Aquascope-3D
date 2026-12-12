import type { ArchetypeProps } from "./registry";

/* Lightweight placeholder archetypes. Each is centred on its connection point, +Y up, metres-agnostic world units,
 * and takes the same props a Blender GLB archetype will take later (registry.ts is the only swap point). */
const mat = (p: ArchetypeProps, opacity = 1) => (
  <meshStandardMaterial
    color={p.tint}
    emissive={p.emphasis === "selected" ? "#ffffff" : p.emphasis === "hover" ? "#445566" : "#000000"}
    emissiveIntensity={p.emphasis === "selected" ? 0.35 : 0.5}
    transparent={opacity < 1}
    opacity={opacity}
    roughness={0.6}
    metalness={0.1}
  />
);

export function JunctionPlaceholder(p: ArchetypeProps) {
  return (
    <mesh>
      <cylinderGeometry args={[0.6, 0.6, 0.6, 20]} />
      {mat(p)}
    </mesh>
  );
}
export function ReservoirPlaceholder(p: ArchetypeProps) {
  return (
    <mesh position={[0, 0.45, 0]}>
      <boxGeometry args={[3, 0.9, 2.2]} />
      {mat(p)}
    </mesh>
  );
}
export function TankPlaceholder(p: ArchetypeProps) {
  return (
    <mesh position={[0, 1.4, 0]}>
      <cylinderGeometry args={[1.1, 1.1, 2.8, 28]} />
      {mat(p)}
    </mesh>
  );
}
export function PumpPlaceholder(p: ArchetypeProps) {
  return (
    <group>
      <mesh>
        <boxGeometry args={[1.1, 0.8, 0.8]} />
        {mat(p)}
      </mesh>
      <mesh position={[0, 0, 0.5]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.32, 0.32, 0.25, 16]} />
        {mat(p)}
      </mesh>
    </group>
  );
}
export function PressureSensorPlaceholder(p: ArchetypeProps) {
  return (
    <group position={[0, 0.3, 0]}>
      <mesh position={[0, 0.7, 0]}>
        <cylinderGeometry args={[0.08, 0.08, 1.4, 8]} />
        {mat({ ...p, tint: "#cfd8e0" })}
      </mesh>
      <mesh position={[0, 1.55, 0]}>
        <sphereGeometry args={[0.75, 24, 16]} />
        {mat(p)}
      </mesh>
    </group>
  );
}
export function FlowMeterPlaceholder(p: ArchetypeProps) {
  return (
    <mesh rotation={[0, 0, Math.PI / 2]}>
      <torusGeometry args={[0.9, 0.2, 12, 28]} />
      {mat(p)}
    </mesh>
  );
}
