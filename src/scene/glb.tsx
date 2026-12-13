import { useGLTF } from "@react-three/drei";
import { Component, Suspense, useLayoutEffect, useMemo, type ComponentType, type ReactNode } from "react";
import * as THREE from "three";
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

function Model({ url, tint, emphasis }: ArchetypeProps & { url: string }) {
  const { scene } = useGLTF(url);
  // one clone per instance; only the "Tint" material is per instance (data-driven colour), "Trim" stays shared
  const obj = useMemo(() => {
    const c = scene.clone(true);
    c.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && (m.material as THREE.Material).name === "Tint")
        m.material = (m.material as THREE.Material).clone();
    });
    return c;
  }, [scene]);
  useLayoutEffect(() => {
    obj.traverse((o) => {
      const m = o as THREE.Mesh;
      const mat = m.isMesh ? (m.material as THREE.MeshStandardMaterial) : null;
      if (!mat || mat.name !== "Tint") return;
      mat.color.set(tint);
      mat.emissive.set(emphasis === "selected" ? "#ffffff" : emphasis === "hover" ? "#445566" : "#000000");
      mat.emissiveIntensity = emphasis === "selected" ? 0.35 : 0.5;
    });
  }, [obj, tint, emphasis]);
  return <primitive object={obj} />;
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
