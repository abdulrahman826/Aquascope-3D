import { useFrame } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { ComponentRef, Network } from "../domain/types";
import type { Layout, LinkGeom } from "./layout";

/** Flow as given by Core, L/s, positive = from → to (EPANET convention). Absent = Core gives no flow for this pipe. */
export type FlowMap = Map<ComponentRef, number | null>;
/** infrastructure: steel pipes with water visible through the wall; schematic: opaque, plan view, no fog;
 * xray: walls nearly clear so the water inside is the subject */
export type SceneView = "infrastructure" | "underground" | "schematic" | "xray";
/** below this |flow| (L/s) the water is drawn still: negligible flow */
export const NEGLIGIBLE_L_S = 0.05;

const UP = new THREE.Vector3(0, 1, 0);
/** orientation (+Y along the run) of a link's main run */
export function orient(g: LinkGeom): THREE.Quaternion {
  const s = g.segs[g.main]!;
  const d = new THREE.Vector3(s.b[0] - s.a[0], s.b[1] - s.a[1], s.b[2] - s.a[2]).normalize();
  return new THREE.Quaternion().setFromUnitVectors(UP, d);
}

/** distance from a node centre to where its fitting ends (matches the archetype sizes) */
const FITTING: Record<string, number> = { junction: 1.15, tank: 1.6, reservoir: 1.4 };

/* Water: an inner core inside a translucent steel shell. Streaks move along the pipe axis only when Core gives a
 * non-negligible flow; direction from its sign, speed from its magnitude (square-root scaled, visual only). */
const WATER_VERT = /* glsl */ `
  attribute float aFlow;
  attribute float aState;
  attribute float aLen;
  attribute float aOff;
  varying vec2 vUv;
  varying float vOff;
  varying float vFlow;
  varying float vState;
  varying float vLen;
  varying vec3 vN;
  varying vec3 vV;
  #include <fog_pars_vertex>
  void main() {
    vUv = uv; vFlow = aFlow; vState = aState; vLen = aLen; vOff = aOff;
    vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vN = normalize(mat3(modelMatrix * instanceMatrix) * normal);
    vV = normalize(cameraPosition - wp.xyz);
    vec4 mvPosition = viewMatrix * wp;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;
const WATER_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uXray;
  varying vec2 vUv;
  varying float vFlow;
  varying float vState;
  varying float vLen;
  varying float vOff;
  varying vec3 vN;
  varying vec3 vV;
  #include <fog_pars_fragment>
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  void main() {
    float facing = abs(dot(normalize(vN), normalize(vV)));
    float fres = pow(1.0 - facing, 2.0);
    // deeper water at the centre of the bore, lighter towards the wall
    vec3 col = mix(vec3(0.03, 0.12, 0.20), vec3(0.16, 0.39, 0.54), 0.25 + 0.55 * facing);
    float moving = (vState > 0.5 && vState < 1.5 && abs(vFlow) > 0.0) ? 1.0 : 0.0;
    float along = vOff + vUv.y * vLen;
    float ang = vUv.x * 6.2832;
    // everything below is advected with Core's flow: coordinate moves at a speed set by the data, sign = direction
    float adv = along - uTime * vFlow * 3.2 * moving;
    if (vState < 1.5) {
      // surface ripples: two crossing wave trains, slow and low-contrast
      float rip = sin(adv * 2.3 + sin(ang * 3.0 + adv * 0.7) * 0.8) * sin(adv * 0.9 - ang * 2.0);
      col += vec3(0.05, 0.09, 0.12) * rip;
      // flow streaks
      float ph = adv * 1.7 + 0.35 * sin(ang * 3.0 + along * 0.9);
      float s = smoothstep(0.75, 1.0, 0.5 + 0.5 * sin(ph)) * (0.55 + 0.45 * sin(ang * 2.0 + along));
      col += vec3(0.28, 0.46, 0.56) * s * clamp(abs(vFlow) * 1.4, 0.25, 1.0) * 0.45 * moving;
      // suspended particles: sparse specks in cells that travel with the water
      vec2 g = vec2(ang * 1.6, adv * 2.4);
      vec2 cell = floor(g), f = fract(g);
      vec2 c = 0.2 + 0.6 * vec2(hash(cell + 3.1), hash(cell + 7.7));
      float speck = step(0.74, hash(cell)) * smoothstep(0.16, 0.0, length((f - c) * vec2(1.0, 1.7)));
      col += vec3(0.52, 0.68, 0.78) * speck * (0.25 + 0.5 * moving);
    }
    // narrow highlight where the bore faces the viewer, plus a soft rim
    col += vec3(0.22, 0.32, 0.40) * pow(facing, 28.0) * 0.4 + vec3(0.10, 0.16, 0.20) * fres;
    if (vState > 1.5) col *= 0.35;
    if (vState < 0.5) col = mix(col, vec3(0.13, 0.17, 0.21), 0.55);
    col *= 1.0 + 0.55 * uXray;
    gl_FragColor = vec4(col, 1.0);
    #include <fog_fragment>
  }`;

export function makeWaterMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      { uTime: { value: 0 }, uXray: { value: 0 } },
    ]),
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
  // wall opacity at the centre / rim of the silhouette; changed per view (schematic opaque, X-ray see-through)
  const shellAlpha = { uA0: { value: 0.18 }, uA1: { value: 0.97 } };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shellAlpha);
    s.fragmentShader = s.fragmentShader
      .replace("void main() {", "uniform float uA0;\nuniform float uA1;\nvoid main() {")
      .replace(
        "#include <opaque_fragment>",
        `diffuseColor.a = mix(uA0, uA1, pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition))), 1.5));
       #include <opaque_fragment>`,
      );
  };
  return Object.assign(m, { shellAlpha });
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

/** Every pipe run in three instanced draws (water core, shell, flanges); a link with a riser is two runs joined by an
 * elbow fitting (drawn by the scene). Picking is done by separate invisible colliders. */
export function Pipes({
  network,
  layout,
  visual,
  motion,
  view = "infrastructure",
}: {
  network: Network;
  layout: Layout;
  visual: Map<ComponentRef, PipeVisual>;
  motion: boolean;
  view?: SceneView;
}) {
  const links = network.links;
  const nodeType = useMemo(() => new Map(network.nodes.map((n) => [n.ref, n.type])), [network]);
  // one instance per straight run, remembering its link
  const runs = useMemo(
    () =>
      links.flatMap((l, li) => {
        const g = layout.links.get(l.ref)!;
        return g.segs.map((s, si) => ({ li, g, s, first: si === 0, last: si === g.segs.length - 1 }));
      }),
    [links, layout],
  );
  const geo = useMemo(
    () => ({
      core: new THREE.CylinderGeometry(1, 1, 1, 18, 1, true),
      shell: new THREE.CylinderGeometry(1, 1, 1, 28, 1, true),
      flange: new THREE.CylinderGeometry(1, 1, 1, 28),
    }),
    [],
  );
  const mats = useMemo(
    () => ({
      water: makeWaterMaterial(),
      shell: makeShellMaterial(),
      flange: new THREE.MeshStandardMaterial({ color: "#6d757c", metalness: 0.75, roughness: 0.4 }),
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
    const n = runs.length;
    return {
      flow: new THREE.InstancedBufferAttribute(new Float32Array(n), 1),
      state: new THREE.InstancedBufferAttribute(new Float32Array(n), 1),
      len: new THREE.InstancedBufferAttribute(new Float32Array(n), 1),
      off: new THREE.InstancedBufferAttribute(new Float32Array(n), 1),
    };
  }, [runs]);

  // geometry placement: once per layout
  useLayoutEffect(() => {
    const m = new THREE.Matrix4(),
      s = new THREE.Vector3(),
      p = new THREE.Vector3(),
      q = new THREE.Quaternion(),
      dir = new THREE.Vector3();
    let f = 0;
    runs.forEach(({ li, g, s: run, first, last }, i) => {
      const l = links[li]!;
      dir.set(run.b[0] - run.a[0], run.b[1] - run.a[1], run.b[2] - run.a[2]).normalize();
      q.setFromUnitVectors(UP, dir);
      p.set((run.a[0] + run.b[0]) / 2, (run.a[1] + run.b[1]) / 2, (run.a[2] + run.b[2]) / 2);
      core.current!.setMatrixAt(i, m.compose(p, q, s.set(g.radius * 0.78, run.len, g.radius * 0.78)));
      shell.current!.setMatrixAt(i, m.compose(p, q, s.set(g.radius, run.len, g.radius)));
      attrs.len.setX(i, run.len);
      attrs.off.setX(i, run.off);
      // flanged joints where the pipe meets a node's fitting
      const ends: [readonly number[], ComponentRef, number][] = [];
      if (first) ends.push([run.a, l.from, 1]);
      if (last) ends.push([run.b, l.to, -1]);
      for (const [at, node, sign] of ends) {
        const off = FITTING[nodeType.get(node) ?? "junction"] ?? 1;
        p.set(at[0]!, at[1]!, at[2]!).addScaledVector(dir, sign * Math.min(off, run.len / 2 - 0.1));
        flange.current!.setMatrixAt(f++, m.compose(p, q, s.set(g.radius * 1.32, 0.16, g.radius * 1.32)));
      }
    });
    flange.current!.count = f;
    for (const im of [core.current!, shell.current!, flange.current!]) {
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
    }
    attrs.len.needsUpdate = attrs.off.needsUpdate = true;
  }, [runs, links, nodeType, attrs]);

  // data-driven state: whenever the visual map changes
  useLayoutEffect(() => {
    const c = new THREE.Color();
    runs.forEach(({ li }, i) => {
      const v = visual.get(links[li]!.ref)!;
      shell.current!.setColorAt(i, c.set(v.color));
      attrs.flow.setX(i, v.state === "flow" ? v.speed : 0);
      attrs.state.setX(i, v.state === "nodata" ? 0 : v.state === "flow" ? 1 : 2);
    });
    shell.current!.instanceColor!.needsUpdate = true;
    attrs.flow.needsUpdate = attrs.state.needsUpdate = true;
  }, [runs, links, visual, attrs]);

  useLayoutEffect(() => {
    const [a0, a1] = view === "schematic" ? [1, 1] : view === "xray" ? [0.04, 0.42] : [0.2, 0.97];
    mats.shell.shellAlpha.uA0.value = a0;
    mats.shell.shellAlpha.uA1.value = a1;
    mats.shell.transparent = view !== "schematic";
    mats.shell.depthWrite = view === "schematic";
    mats.shell.needsUpdate = true;
    mats.water.uniforms.uXray!.value = view === "xray" ? 1 : 0;
  }, [view, mats]);

  useFrame((_, dt) => {
    if (motion) mats.water.uniforms.uTime!.value += Math.min(dt, 0.1);
  });

  const n = runs.length;
  return (
    <group>
      <instancedMesh ref={core} args={[geo.core, mats.water, n]} frustumCulled={false}>
        <primitive attach="geometry-attributes-aFlow" object={attrs.flow} />
        <primitive attach="geometry-attributes-aState" object={attrs.state} />
        <primitive attach="geometry-attributes-aLen" object={attrs.len} />
        <primitive attach="geometry-attributes-aOff" object={attrs.off} />
      </instancedMesh>
      <instancedMesh ref={shell} args={[geo.shell, mats.shell, n]} renderOrder={2} castShadow />
      <instancedMesh ref={flange} args={[geo.flange, mats.flange, n * 2]} castShadow />
    </group>
  );
}
