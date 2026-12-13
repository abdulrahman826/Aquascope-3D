import { useFrame } from "@react-three/fiber";
import { useLayoutEffect, useMemo } from "react";
import * as THREE from "three";
import type { Vec3 } from "./layout";

/** A leak drawn at a pipe midpoint (Core models the leak on the pipe, not at a surveyed point). Only for a leak that
 * is established: simulator truth after onset, or Core's leak model outflow on the remediation run. `intensity`
 * (0–1) comes from that data. The particle count is fixed per quality profile; positions are computed on the GPU,
 * so nothing is allocated per frame. */
export function Leak({
  at,
  radius,
  ground,
  intensity,
  particles,
  motion,
}: {
  at: Vec3;
  radius: number;
  ground: number;
  intensity: number;
  particles: number;
  motion: boolean;
}) {
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const seed = new Float32Array(particles * 2);
    for (let i = 0; i < particles; i++) {
      seed[i * 2] = (i + 0.5) / particles; // phase
      seed[i * 2 + 1] = (i * 0.618034) % 1; // angle (golden ratio spread)
    }
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(particles * 3), 3));
    g.setAttribute("aSeed", new THREE.BufferAttribute(seed, 2));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 6);
    return g;
  }, [particles]);
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uI: { value: 0 },
          uR: { value: radius },
          uPx: { value: 1 },
        },
        vertexShader: /* glsl */ `
          attribute vec2 aSeed;
          uniform float uTime; uniform float uI; uniform float uR; uniform float uPx;
          varying float vA;
          void main() {
            float t = fract(uTime * 0.55 + aSeed.x);
            float a = aSeed.y * 6.2832;
            vec3 dir = normalize(vec3(cos(a) * 0.32, 1.0, sin(a) * 0.32));
            float v0 = 2.8 + 3.6 * uI;
            vec3 p = dir * (uR + v0 * t) + vec3(0.0, -3.2 * t * t, 0.0);
            vec4 mv = modelViewMatrix * vec4(p, 1.0);
            gl_Position = projectionMatrix * mv;
            gl_PointSize = (3.0 + 6.0 * (1.0 - t)) * uPx * (60.0 / -mv.z);
            vA = (aSeed.x < 0.15 + 0.85 * uI) ? (1.0 - t) * 0.75 : 0.0;
          }`,
        fragmentShader: /* glsl */ `
          varying float vA;
          void main() {
            if (vA <= 0.0) discard;
            float d = length(gl_PointCoord - 0.5);
            if (d > 0.5) discard;
            gl_FragColor = vec4(0.62, 0.82, 0.95, vA * (1.0 - d * 2.0));
          }`,
        transparent: true,
        depthWrite: false,
      }),
    [radius],
  );
  useLayoutEffect(
    () => () => {
      geo.dispose();
      mat.dispose();
    },
    [geo, mat],
  );
  mat.uniforms.uI!.value = intensity;
  useFrame((s, dt) => {
    mat.uniforms.uPx!.value = s.gl.getPixelRatio();
    if (motion) mat.uniforms.uTime!.value += Math.min(dt, 0.1);
  });
  return (
    <group>
      <points position={at} geometry={geo} material={mat} renderOrder={3} />
      {/* standing water where the escaping water collects in the trench */}
      <mesh position={[at[0], ground + 0.12, at[2]]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[1.0 + 1.8 * intensity, 40]} />
        <meshStandardMaterial
          color="#2d6f8f"
          transparent
          opacity={0.75}
          roughness={0.05}
          metalness={0.1}
          depthWrite={false}
        />
      </mesh>
    </group>
  );
}
