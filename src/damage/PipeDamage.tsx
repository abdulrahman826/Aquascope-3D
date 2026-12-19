import { useLayoutEffect, useMemo } from "react";
import * as THREE from "three";
import { COLORS } from "../scene/palette";
import { damageShape, pipeFrame } from "./geometry";
import type { DamageRecord } from "./record";

/** A pipe segment (open cylinder, steel shell) with the damage drawn from Core's record. Reusable parametric geometry:
 * no per-pipe asset. `suspected` draws only an amber dashed ring: a hypothesis never gets crack geometry. */
export function PipeDamage({
  diameterMm,
  record,
  suspected,
  waterTint,
}: {
  diameterMm: number;
  record: DamageRecord | null;
  suspected: boolean;
  waterTint: string;
}) {
  const { radiusM: R, segmentM: Ls } = pipeFrame(diameterMm);
  const shape = useMemo(() => (record ? damageShape(record, diameterMm) : null), [record, diameterMm]);
  const shell = useMemo(() => new THREE.CylinderGeometry(R, R, Ls, 56, 1, true), [R, Ls]);
  const water = useMemo(
    () => new THREE.CylinderGeometry(R * 0.86, R * 0.86, Ls * 0.998, 40, 1, true),
    [R, Ls],
  );
  const band = useMemo(
    () =>
      shape?.kind === "band"
        ? new THREE.CylinderGeometry(
            R * 1.004,
            R * 1.004,
            shape.heightM,
            64,
            1,
            true,
            shape.thetaStart,
            shape.thetaLength,
          )
        : null,
    [shape, R],
  );
  // a slightly wider halo in the status colour under the dark crack keeps a hairline readable against the steel
  const halo = useMemo(
    () =>
      shape?.kind === "band"
        ? new THREE.CylinderGeometry(
            R * 1.002,
            R * 1.002,
            shape.heightM * (shape.type === "transverse" ? 2.6 : 1.04),
            64,
            1,
            true,
            shape.thetaStart - (shape.type === "longitudinal" ? shape.thetaLength * 0.8 : 0),
            shape.thetaLength * (shape.type === "longitudinal" ? 2.6 : 1.0),
          )
        : null,
    [shape, R],
  );
  const ring = useMemo(() => new THREE.TorusGeometry(R * 1.08, R * 0.025, 8, 64), [R]);
  useLayoutEffect(
    () => () => [shell, water, band, halo, ring].forEach((g) => g?.dispose()),
    [shell, water, band, halo, ring],
  );
  const crackColor = record?.status === "CONFIRMED_SIMULATED" ? COLORS.truth : COLORS.model;
  return (
    <group rotation={[0, 0, Math.PI / 2]} data-testid="pipe-segment">
      <mesh geometry={shell}>
        <meshStandardMaterial
          color={COLORS.pipe}
          metalness={0.25}
          roughness={0.55}
          side={THREE.DoubleSide}
          transparent
          opacity={0.8}
        />
      </mesh>
      <mesh geometry={water}>
        <meshStandardMaterial
          color={waterTint}
          transparent
          opacity={0.35}
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[0, (s * Ls) / 2, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[R * 1.06, R * 0.07, 10, 48]} />
          <meshStandardMaterial color={COLORS.pipeHover} metalness={0.8} roughness={0.35} />
        </mesh>
      ))}
      {shape?.kind === "band" && band && (
        <group name="damage-crack" position={[0, shape.yM, 0]}>
          {halo && (
            <mesh geometry={halo}>
              <meshBasicMaterial color={crackColor} side={THREE.DoubleSide} />
            </mesh>
          )}
          <mesh geometry={band}>
            <meshBasicMaterial color="#05080b" side={THREE.DoubleSide} />
          </mesh>
        </group>
      )}
      {shape?.kind === "opening" && (
        <group
          name="damage-opening"
          rotation={[0, shape.thetaCentre - Math.PI / 2, 0]}
          position={[0, shape.yM, 0]}
        >
          <mesh
            position={[R * 1.004, 0, 0]}
            rotation={[0, Math.PI / 2, 0]}
            scale={[shape.minorM, shape.majorM, 1]}
          >
            <circleGeometry args={[1, 40]} />
            <meshBasicMaterial color="#05080b" side={THREE.DoubleSide} />
          </mesh>
          <mesh
            position={[R * 1.006, 0, 0]}
            rotation={[0, Math.PI / 2, 0]}
            scale={[shape.minorM, shape.majorM, 1]}
          >
            <ringGeometry args={[0.92, 1, 40]} />
            <meshBasicMaterial color={crackColor} side={THREE.DoubleSide} />
          </mesh>
        </group>
      )}
      {suspected && !record && (
        <mesh name="damage-suspected-ring" geometry={ring} rotation={[Math.PI / 2, 0, 0]}>
          <meshBasicMaterial color={COLORS.model} transparent opacity={0.6} />
        </mesh>
      )}
    </group>
  );
}
