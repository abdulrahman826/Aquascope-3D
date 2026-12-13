import { useFrame } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { ComponentRef, Network } from "../domain/types";
import type { Layout, LinkGeom } from "./layout";

/** Flow as given by Core, L/s, positive = from → to (EPANET convention). Absent = Core gives no flow for this pipe. */
export type FlowMap = Map<ComponentRef, number | null>;
/** below this |flow| (L/s) the water is drawn still: negligible flow */
export const NEGLIGIBLE_L_S = 0.05;

const UP = new THREE.Vector3(0, 1, 0);
export function orient(g: LinkGeom): THREE.Quaternion {
  const d = new THREE.Vector3(g.b[0] - g.a[0], g.b[1] - g.a[1], g.b[2] - g.a[2]).normalize();
  return new THREE.Quaternion().setFromUnitVectors(UP, d);
}

/** distance from a node centre to where its fitting ends (matches the archetype sizes) */
const FITTING: Record<string, number> = { junction: 0.72, tank: 1.25, reservoir: 1.65 };

/* Water: an inner core inside a translucent steel shell. Streaks move along the pipe axis only when Core gives a
 * non-negligible flow; direction from its sign, speed from its magnitude (square-root scaled, visual only). */
const WATER_VERT = /* glsl */ `
  attribute float aFlow;
  attribute float aState;
  attribute float aLen;
  varying vec2 vUv;
  varying float vFlow;
  varying float vState;
  varying float vLen;
  varying vec3 vN;
  varying vec3 vV;
  #include <fog_pars_vertex>
  void main() {
    vUv = uv; vFlow = aFlow; vState = aState; vLen = aLen;
    vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vN = normalize(mat3(modelMatrix * instanceMatrix) * normal);
    vV = normalize(cameraPosition - wp.xyz);
    vec4 mvPosition = viewMatrix * wp;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;
const WATER_FRAG = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv;
  varying float vFlow;
  varying float vState;
  varying float vLen;
  varying vec3 vN;
  varying vec3 vV;
  #include <fog_pars_fragment>
  void main() {
    float facing = abs(dot(normalize(vN), normalize(vV)));
    float fres = pow(1.0 - facing, 2.0);
    vec3 col = mix(vec3(0.05, 0.16, 0.25), vec3(0.17, 0.38, 0.52), 0.3 + 0.5 * facing);
    col += vec3(0.10, 0.16, 0.20) * fres;
    if (vState > 0.5 && vState < 1.5 && abs(vFlow) > 0.0) {
      float along = vUv.y * vLen;
      float wob = 0.35 * sin(vUv.x * 18.85 + along * 0.9);
      float ph = along * 1.7 - uTime * vFlow * 3.2 + wob;
      float s = smoothstep(0.72, 1.0, 0.5 + 0.5 * sin(ph)) * (0.55 + 0.45 * sin(vUv.x * 6.283 * 2.0 + along));
      col += vec3(0.30, 0.48, 0.58) * s * clamp(abs(vFlow) * 1.4, 0.25, 1.0) * 0.55;
    }
    if (vState > 1.5) col *= 0.35;
    if (vState < 0.5) col = mix(col, vec3(0.13, 0.17, 0.21), 0.5);
    gl_FragColor = vec4(col, 1.0);
    #include <fog_fragment>
  }`;

export function makeWaterMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 } }]),
    vertexShader: WATER_VERT,
    fragmentShader: WATER_FRAG,
    fog: true,
  });
}

/** Steel shell: thin, translucent at the centre and nearly opaque at the rims, so it reads as a pipe wall with
 * water inside. */
function makeShellMaterial() {
  const m = new THREE.MeshStandardMaterial({
    color: "#ffffff",
    metalness: 0.65,
    roughness: 0.38,
    transparent: true,
    depthWrite: false,
  });
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace(
      "#include <opaque_fragment>",
      `diffuseColor.a = mix(0.18, 0.97, pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition))), 1.5));
       #include <opaque_fragment>`,
    );
  };
  return m;
}

export type PipeVisual = {
  /** shell colour (selection, remediation magnitude, closed) */
  color: string;
  state: "nodata" | "flow" | "closed";
  /** signed, normalised flow speed −1…1 (0 = still) */
  speed: number;
};

/** Water state of one pipe from Core's flow for the shown time. Never invents a value: no entry or null = no data
 * (still, desaturated); below NEGLIGIBLE_L_S = still; otherwise signed speed, square-root scaled against `scale`. */
export function waterState(
  q: number | null | undefined,
  closed: boolean,
  scale: number,
): Pick<PipeVisual, "state" | "speed"> {
  if (closed) return { state: "closed", speed: 0 };
  if (q === undefined || q === null || !Number.isFinite(q)) return { state: "nodata", speed: 0 };
  if (Math.abs(q) < NEGLIGIBLE_L_S) return { state: "flow", speed: 0 };
  return {
    state: "flow",
    speed: Math.sign(q) * Math.sqrt(Math.min(1, Math.abs(q) / (scale > 0 ? scale : 1))),
  };
}

/** Every pipe in three instanced draws (water core, shell, flanges); picking is done by separate invisible colliders. */
export function Pipes({
  network,
  layout,
  visual,
  motion,
}: {
  network: Network;
  layout: Layout;
  visual: Map<ComponentRef, PipeVisual>;
  motion: boolean;
}) {
  const links = network.links;
  const nodeType = useMemo(() => new Map(network.nodes.map((n) => [n.ref, n.type])), [network]);
  const geo = useMemo(
    () => ({
      core: new THREE.CylinderGeometry(1, 1, 1, 18, 1, true),
      shell: new THREE.CylinderGeometry(1, 1, 1, 24, 1, true),
      flange: new THREE.CylinderGeometry(1, 1, 1, 24),
    }),
    [],
  );
  const mats = useMemo(
    () => ({
      water: makeWaterMaterial(),
      shell: makeShellMaterial(),
      flange: new THREE.MeshStandardMaterial({ color: "#7c8792", metalness: 0.7, roughness: 0.42 }),
    }),
    [],
  );
  useLayoutEffect(
    () => () => {
      Object.values(geo).forEach((g) => g.dispose());
      Object.values(mats).forEach((m) => m.dispose());
    },
    [geo, mats],
  );
  const core = useRef<THREE.InstancedMesh>(null);
  const shell = useRef<THREE.InstancedMesh>(null);
  const flange = useRef<THREE.InstancedMesh>(null);
  const attrs = useMemo(() => {
    const n = links.length;
    return {
      flow: new THREE.InstancedBufferAttribute(new Float32Array(n), 1),
      state: new THREE.InstancedBufferAttribute(new Float32Array(n), 1),
      len: new THREE.InstancedBufferAttribute(new Float32Array(n), 1),
    };
  }, [links]);

  // geometry placement: once per layout
  useLayoutEffect(() => {
    const m = new THREE.Matrix4(),
      s = new THREE.Vector3(),
      p = new THREE.Vector3();
    links.forEach((l, i) => {
      const g = layout.links.get(l.ref)!;
      const q = orient(g);
      p.set(...g.mid);
      core.current!.setMatrixAt(i, m.compose(p, q, s.set(g.radius * 0.74, g.length, g.radius * 0.74)));
      shell.current!.setMatrixAt(i, m.compose(p, q, s.set(g.radius, g.length, g.radius)));
      attrs.len.setX(i, g.length);
      const dir = new THREE.Vector3(g.b[0] - g.a[0], g.b[1] - g.a[1], g.b[2] - g.a[2]).normalize();
      const ends: [readonly number[], ComponentRef, number][] = [
        [g.a, l.from, 1],
        [g.b, l.to, -1],
      ];
      ends.forEach(([at, node, sign], k) => {
        const off = FITTING[nodeType.get(node) ?? "junction"] ?? 0.72;
        p.set(at[0]!, at[1]!, at[2]!).addScaledVector(dir, sign * Math.min(off, g.length / 2 - 0.1));
        flange.current!.setMatrixAt(i * 2 + k, m.compose(p, q, s.set(g.radius * 1.5, 0.16, g.radius * 1.5)));
      });
    });
    for (const im of [core.current!, shell.current!, flange.current!]) {
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
    }
    attrs.len.needsUpdate = true;
  }, [links, layout, nodeType, attrs]);

  // data-driven state: whenever the visual map changes
  useLayoutEffect(() => {
    const c = new THREE.Color();
    links.forEach((l, i) => {
      const v = visual.get(l.ref)!;
      shell.current!.setColorAt(i, c.set(v.color));
      attrs.flow.setX(i, v.state === "flow" ? v.speed : 0);
      attrs.state.setX(i, v.state === "nodata" ? 0 : v.state === "flow" ? 1 : 2);
    });
    shell.current!.instanceColor!.needsUpdate = true;
    attrs.flow.needsUpdate = attrs.state.needsUpdate = true;
  }, [links, visual, attrs]);

  useFrame((_, dt) => {
    if (motion) mats.water.uniforms.uTime!.value += Math.min(dt, 0.1);
  });

  const n = links.length;
  return (
    <group>
      <instancedMesh ref={core} args={[geo.core, mats.water, n]} frustumCulled={false}>
        <primitive attach="geometry-attributes-aFlow" object={attrs.flow} />
        <primitive attach="geometry-attributes-aState" object={attrs.state} />
        <primitive attach="geometry-attributes-aLen" object={attrs.len} />
      </instancedMesh>
      <instancedMesh ref={shell} args={[geo.shell, mats.shell, n]} renderOrder={2} />
      <instancedMesh ref={flange} args={[geo.flange, mats.flange, n * 2]} />
    </group>
  );
}
