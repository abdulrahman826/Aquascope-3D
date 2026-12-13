import { Canvas, useThree, type ThreeEvent } from "@react-three/fiber";
import { Html, OrbitControls } from "@react-three/drei";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import type { ComponentRef, Network } from "../domain/types";
import { computeLayout, type Layout, type LinkGeom, type Vec3 } from "./layout";
import { ARCHETYPES, type ArchetypeProps } from "./registry";
import { CLOSED_LINK, COLORS } from "./palette";

export type Marker = { ref: ComponentRef; kind: "model" | "measure" | "truth"; label: string };
export type SceneProps = {
  network: Network;
  selected: ComponentRef | null;
  hovered: ComponentRef | null;
  onSelect: (r: ComponentRef | null) => void;
  onHover: (r: ComponentRef | null) => void;
  /** per-sensor tint from data (observed residual); undefined = neutral */
  sensorTint: Map<ComponentRef, string>;
  markers: Marker[];
  showLabels: boolean;
  resetToken: number;
  /** remediation view: per-link / per-node colours from Core-simulated values; closed links drawn dark */
  linkColor?: Map<ComponentRef, string>;
  nodeColor?: Map<ComponentRef, string>;
  closed?: Set<ComponentRef>;
};

const UP = new THREE.Vector3(0, 1, 0);
/** world-unit radius around a node centre where links do not take picks */
const NODE_CLEAR = 1.4;
function orient(g: LinkGeom): THREE.Quaternion {
  const d = new THREE.Vector3(g.b[0] - g.a[0], g.b[1] - g.a[1], g.b[2] - g.a[2]).normalize();
  return new THREE.Quaternion().setFromUnitVectors(UP, d);
}
const emph = (
  ref: ComponentRef,
  sel: ComponentRef | null,
  hov: ComponentRef | null,
): ArchetypeProps["emphasis"] => (ref === sel ? "selected" : ref === hov ? "hover" : "none");

function Label({
  at,
  text,
  tone,
}: {
  at: Vec3;
  text: string;
  tone?: "model" | "measure" | "truth" | "sensor" | undefined;
}) {
  return (
    <Html position={at} center zIndexRange={[10, 0]} style={{ pointerEvents: "none" }}>
      <div className={`scene-label ${tone ?? ""}`}>{text}</div>
    </Html>
  );
}

/** Test/diagnostic hook: renders N frames synchronously and reports timing and the WebGL renderer in use. */
function PerfProbe({ layout }: { layout: Layout }) {
  const { gl, scene, camera } = useThree();
  useEffect(() => {
    const ctx = gl.getContext();
    const ext = ctx.getExtension("WEBGL_debug_renderer_info");
    const w = window as unknown as Record<string, unknown>;
    w.__AQ3D_PERF__ = {
      /** screen position (page px) of a component's anchor point, for tests */
      project(ref: ComponentRef) {
        const at = layout.nodes.get(ref) ?? layout.links.get(ref)?.mid;
        if (!at) return null;
        const v = new THREE.Vector3(...at).project(camera);
        const r = gl.domElement.getBoundingClientRect();
        return [r.left + ((v.x + 1) / 2) * r.width, r.top + ((1 - v.y) / 2) * r.height];
      },
      renderer: ext ? String(ctx.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : "unavailable",
      async measure(frames = 240) {
        const times: number[] = [];
        for (let i = 0; i < frames; i++) {
          await new Promise((r) => requestAnimationFrame(r));
          const t0 = performance.now();
          camera.position.applyAxisAngle(UP, 0.01);
          camera.lookAt(0, 0, 0);
          gl.render(scene, camera);
          ctx.finish();
          times.push(performance.now() - t0);
        }
        times.sort((a, b) => a - b);
        return {
          frames,
          medianMs: times[frames >> 1],
          p95Ms: times[Math.floor(frames * 0.95)],
          drawCalls: gl.info.render.calls,
          triangles: gl.info.render.triangles,
        };
      },
    };
  }, [gl, scene, camera, layout]);
  return null;
}

function Controls({ extent, resetToken }: { extent: number; resetToken: number }) {
  const ref = useRef<OrbitControlsImpl>(null);
  const { camera, invalidate } = useThree();
  useEffect(() => {
    camera.position.set(0, extent * 2.3, extent * 1.3);
    camera.lookAt(0, 0, 0);
    ref.current?.target.set(0, 0, 0);
    ref.current?.update();
    invalidate();
  }, [resetToken, extent, camera, invalidate]);
  return (
    <OrbitControls
      ref={ref}
      makeDefault
      enableDamping={false}
      minDistance={6}
      maxDistance={extent * 4}
      maxPolarAngle={Math.PI * 0.49}
    />
  );
}

export function NetworkScene(p: SceneProps) {
  // drei <Html> mounted in the same commit as the Canvas can lose its first root while the event target attaches;
  // mount labels only after the Canvas exists.
  const [ready, setReady] = useState(false);
  const layout = useMemo(() => computeLayout(p.network), [p.network]);
  const sensorLinks = useMemo(
    () => new Set(p.network.links.filter((l) => l.flowSensor).map((l) => l.ref)),
    [p.network],
  );
  const pick = (ref: ComponentRef) => ({
    onClick: (e: ThreeEvent<MouseEvent>) => {
      e.stopPropagation();
      p.onSelect(ref);
    },
    onPointerOver: (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      p.onHover(ref);
      document.body.style.cursor = "pointer";
    },
    onPointerOut: () => {
      p.onHover(null);
      document.body.style.cursor = "";
    },
  });
  const markerAt = (ref: ComponentRef): Vec3 | undefined => {
    const n = layout.nodes.get(ref);
    if (n) return [n[0], n[1] + 2.6, n[2]];
    const l = layout.links.get(ref);
    return l ? [l.mid[0], l.mid[1] + 1.6, l.mid[2]] : undefined;
  };

  return (
    <Canvas
      frameloop="demand"
      dpr={[1, 1.5]}
      gl={{ antialias: true, preserveDrawingBuffer: false }}
      camera={{ fov: 40, near: 0.5, far: 500 }}
      onCreated={() => setReady(true)}
      onPointerMissed={() => p.onSelect(null)}
      data-testid="network-canvas"
    >
      <color attach="background" args={["#11171d"]} />
      <ambientLight intensity={0.7} />
      <directionalLight position={[20, 40, 15]} intensity={1.6} />
      <gridHelper args={[layout.extent * 3, 30, "#2a3642", "#1d262f"]} position={[0, -0.3, 0]} />
      <Controls extent={layout.extent} resetToken={p.resetToken} />
      <PerfProbe layout={layout} />

      {p.network.links.map((l) => {
        const g = layout.links.get(l.ref)!;
        const q = orient(g);
        const e = emph(l.ref, p.selected, p.hovered);
        const color =
          e === "selected"
            ? COLORS.selected
            : e === "hover"
              ? COLORS.pipeHover
              : p.closed?.has(l.ref)
                ? CLOSED_LINK
                : (p.linkColor?.get(l.ref) ?? COLORS.pipe);
        const Pump = ARCHETYPES.pump.component,
          Meter = ARCHETYPES.flow_meter.component;
        return (
          <group key={l.ref} userData={{ ref: l.ref }}>
            <mesh position={g.mid} quaternion={q}>
              <cylinderGeometry args={[g.radius, g.radius, g.length, 14]} />
              <meshStandardMaterial color={color} roughness={0.7} metalness={0.15} />
            </mesh>
            {/* invisible, thicker collider so thin pipes are easy to pick; trimmed at both ends so node areas pick the node */}
            <mesh position={g.mid} quaternion={q} {...pick(l.ref)} userData={{ ref: l.ref }}>
              <cylinderGeometry
                args={[
                  Math.max(0.55, g.radius * 2.5),
                  Math.max(0.55, g.radius * 2.5),
                  Math.max(0.2, g.length - 2 * NODE_CLEAR),
                  8,
                ]}
              />
              <meshBasicMaterial transparent opacity={0} depthWrite={false} />
            </mesh>
            {l.type === "pump" && (
              <group position={g.mid} {...pick(l.ref)}>
                <Pump tint={COLORS.pump} emphasis={e} />
              </group>
            )}
            {sensorLinks.has(l.ref) && (
              <group position={g.mid} quaternion={q} {...pick(l.ref)}>
                <group rotation={[0, 0, Math.PI / 2]}>
                  <Meter tint={p.sensorTint.get(l.ref) ?? COLORS.observed} emphasis={e} />
                </group>
              </group>
            )}
            {p.showLabels && ready && (
              <Label
                at={[g.mid[0], g.mid[1] + 0.7, g.mid[2]]}
                text={`${l.type === "pump" ? "pump" : "pipe"} ${l.id}`}
              />
            )}
          </group>
        );
      })}

      {p.network.nodes.map((n) => {
        const at = layout.nodes.get(n.ref)!;
        const e = emph(n.ref, p.selected, p.hovered);
        const A = ARCHETYPES[n.type].component;
        const S = ARCHETYPES.pressure_sensor.component;
        const tint =
          p.nodeColor?.get(n.ref) ??
          (n.type === "junction" ? COLORS.junction : n.type === "tank" ? COLORS.tank : COLORS.reservoir);
        return (
          <group key={n.ref} position={at} {...pick(n.ref)} userData={{ ref: n.ref }}>
            <A tint={tint} emphasis={e} />
            {n.pressureSensor && <S tint={p.sensorTint.get(n.ref) ?? COLORS.observed} emphasis={e} />}
            {p.showLabels && ready && (
              <Label
                at={[0, n.type === "tank" ? 3.4 : n.pressureSensor ? 2.0 : 0.9, 0]}
                text={`${n.type} ${n.id}`}
                tone={n.pressureSensor ? "sensor" : undefined}
              />
            )}
          </group>
        );
      })}

      {p.markers.map((m, i) => {
        const at = markerAt(m.ref);
        if (!at) return null;
        const color =
          m.kind === "truth" ? COLORS.truth : m.kind === "measure" ? COLORS.observed : COLORS.model;
        return (
          <group key={`${m.ref}-${m.kind}-${i}`} position={at}>
            <mesh rotation={[Math.PI / 2, 0, 0]}>
              <torusGeometry args={[0.9, 0.09, 8, 32]} />
              <meshBasicMaterial color={color} transparent opacity={m.kind === "model" ? 0.55 : 0.95} />
            </mesh>
            {ready && <Label at={[0, 0.9, 0]} text={m.label} tone={m.kind} />}
          </group>
        );
      })}
    </Canvas>
  );
}
