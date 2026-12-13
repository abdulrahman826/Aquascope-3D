import { useLayoutEffect, useMemo } from "react";
import * as THREE from "three";
import type { Layout } from "./layout";

/** Illustrative cutaway: the network sits in an excavated section of ground, seen through the open front. Soil layers
 * on the cut faces, a paved surface around the opening. Not geography: Net1's coordinates are schematic, and the
 * legend says so. Walls face inward (back faces culled), so from outside the pit they never hide the network. */
export function Underground({ layout, floorY }: { layout: Layout; floorY: number }) {
  const box = useMemo(() => {
    const ps = [...layout.nodes.values()];
    const m = 3.2;
    return {
      x0: Math.min(...ps.map((p) => p[0])) - m,
      x1: Math.max(...ps.map((p) => p[0])) + m,
      z0: Math.min(...ps.map((p) => p[2])) - m,
      z1: Math.max(...ps.map((p) => p[2])) + m,
      top: Math.max(...ps.map((p) => p[1])) + 4.2,
    };
  }, [layout]);

  const res = useMemo(() => {
    // soil strata, top to bottom: topsoil, clay, sand, gravel bedding; a few hand-picked muted bands
    const c = document.createElement("canvas");
    c.width = 4;
    c.height = 128;
    const g = c.getContext("2d")!;
    const bands: [number, string][] = [
      [0.0, "#5b5249"],
      [0.06, "#3f3b37"],
      [0.12, "#6b5a48"],
      [0.38, "#5f5042"],
      [0.42, "#7a6a55"],
      [0.7, "#6a5d4c"],
      [0.74, "#504e4a"],
      [1.0, "#44443f"],
    ];
    for (let i = 0; i < bands.length - 1; i++) {
      g.fillStyle = bands[i]![1];
      g.fillRect(0, bands[i]![0] * 128, 4, (bands[i + 1]![0] - bands[i]![0]) * 128 + 1);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const wall = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.96,
      metalness: 0,
      side: THREE.FrontSide,
    });
    const surface = new THREE.MeshStandardMaterial({ color: "#1c2228", roughness: 0.85, metalness: 0.05 });
    const kerb = new THREE.MeshStandardMaterial({ color: "#5a6570", roughness: 0.6, metalness: 0.1 });
    return { tex, wall, surface, kerb };
  }, []);
  useLayoutEffect(() => () => Object.values(res).forEach((r) => r.dispose()), [res]);

  const { x0, x1, z0, z1, top } = box;
  const h = top - floorY;
  const w = x1 - x0,
    d = z1 - z0;
  const surfaceGeo = useMemo(() => {
    const R = Math.max(w, d) * 3;
    const s = new THREE.Shape([
      new THREE.Vector2(-R, -R),
      new THREE.Vector2(R, -R),
      new THREE.Vector2(R, R),
      new THREE.Vector2(-R, R),
    ]);
    // the opening; shape y is world -z after the rotation below
    s.holes.push(
      new THREE.Path([
        new THREE.Vector2(x0, -z1),
        new THREE.Vector2(x0, -z0),
        new THREE.Vector2(x1, -z0),
        new THREE.Vector2(x1, -z1),
      ]),
    );
    return new THREE.ShapeGeometry(s);
  }, [x0, x1, z0, z1, w, d]);
  useLayoutEffect(() => () => surfaceGeo.dispose(), [surfaceGeo]);

  const cy = floorY + h / 2;
  return (
    <group>
      {/* back wall (faces +z), side walls (face inward); the front is the cut, left open */}
      <mesh position={[(x0 + x1) / 2, cy, z0]} material={res.wall}>
        <planeGeometry args={[w, h]} />
      </mesh>
      <mesh position={[x0, cy, (z0 + z1) / 2]} rotation={[0, Math.PI / 2, 0]} material={res.wall}>
        <planeGeometry args={[d, h]} />
      </mesh>
      <mesh position={[x1, cy, (z0 + z1) / 2]} rotation={[0, -Math.PI / 2, 0]} material={res.wall}>
        <planeGeometry args={[d, h]} />
      </mesh>
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, top, 0]}
        geometry={surfaceGeo}
        material={res.surface}
      />
      {/* thin kerb along the cut edge so the section line reads */}
      <mesh position={[(x0 + x1) / 2, top + 0.06, z1]} material={res.kerb}>
        <boxGeometry args={[w, 0.12, 0.25]} />
      </mesh>
    </group>
  );
}
