import { useGLTF } from "@react-three/drei";
import { useThree } from "@react-three/fiber";
import { Component, Suspense, useLayoutEffect, useMemo, type ComponentType, type ReactNode } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { EMPHASIS } from "./palette";
import type { ArchetypeProps } from "./registry";

/** If a GLB is missing or broken, the placeholder stays: the scene never goes blank because of an asset. */
class Fallback extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

type Part = { geometry: THREE.BufferGeometry; material: THREE.Material; tint: boolean };
/** One merged geometry per material, computed once per GLB and shared by every instance: an archetype costs one
 * draw call per material (2–3) however many meshes it was modelled with. */
const parts = new WeakMap<THREE.Object3D, Part[]>();
function partsOf(scene: THREE.Object3D): Part[] {
  const hit = parts.get(scene);
  if (hit) return hit;
  scene.updateMatrixWorld(true);
  const by = new Map<string, { material: THREE.Material; geos: THREE.BufferGeometry[] }>();
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const mat = m.material as THREE.Material;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", m.geometry.getAttribute("position").clone());
    g.setAttribute("normal", m.geometry.getAttribute("normal").clone());
    if (m.geometry.index) g.setIndex(m.geometry.index.clone());
    g.applyMatrix4(m.matrixWorld);
    const e = by.get(mat.name) ?? { material: mat, geos: [] };
    e.geos.push(g.index ? g : g.toNonIndexed());
    by.set(mat.name, e);
  });
  const out = [...by.entries()].map(([name, e]) => ({
    geometry: mergeGeometries(e.geos.map((g) => (g.index ? g.toNonIndexed() : g)))!,
    material: e.material,
    tint: name === "Tint",
  }));
  parts.set(scene, out);
  return out;
}

function Model({ url, tint, emphasis }: ArchetypeProps & { url: string }) {
  const { scene } = useGLTF(url);
  const ps = partsOf(scene);
  // only the "Tint" material is per instance (data-driven colour and emphasis); the others stay shared
  const tintMat = useMemo(() => {
    const t = ps.find((p) => p.tint);
    return t ? (t.material.clone() as THREE.MeshStandardMaterial) : null;
  }, [ps]);
  useLayoutEffect(() => () => tintMat?.dispose(), [tintMat]);
  const invalidate = useThree((s) => s.invalidate);
  useLayoutEffect(() => {
    invalidate(); // demand rendering: draw again once the model has arrived
    if (!tintMat) return;
    tintMat.color.set(tint);
    tintMat.emissive.set(EMPHASIS[emphasis][0]);
    tintMat.emissiveIntensity = EMPHASIS[emphasis][1];
  }, [tintMat, tint, emphasis, invalidate]);
  return (
    // shared geometry/materials: never disposed by React on unmount
    <group dispose={null}>
      {ps.map((p, i) => (
        <mesh
          key={i}
          geometry={p.geometry}
          material={p.tint && tintMat ? tintMat : p.material}
          castShadow
          receiveShadow
        />
      ))}
    </group>
  );
}

export function glbArchetype(
  url: string,
  Placeholder: ComponentType<ArchetypeProps>,
): ComponentType<ArchetypeProps> {
  useGLTF.preload(url);
  return function GlbArchetype(p: ArchetypeProps) {
    const fb = <Placeholder {...p} />;
    return (
      <Fallback fallback={fb}>
        <Suspense fallback={fb}>
          <Model url={url} {...p} />
        </Suspense>
      </Fallback>
    );
  };
}
