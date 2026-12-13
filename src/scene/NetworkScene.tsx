import { Canvas, useThree, type ThreeEvent } from "@react-three/fiber";
import { Html, PerformanceMonitor } from "@react-three/drei";
import { useEffect, useMemo, useState } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { ComponentRef, Network } from "../domain/types";
import { useSettings, type Profile } from "../settings/Settings";
import { CameraRig, fogRange } from "./camera";
import { alongMain, computeLayout, LAYOUT, type Layout, type Vec3 } from "./layout";
import { Leak } from "./leak";
import { Underground } from "./underground";
import { Pipes, waterState, type FlowMap, type PipeVisual, type SceneView } from "./pipes";
import { ARCHETYPES, type ArchetypeProps } from "./registry";
import { PUMP_PIT, TankTower, World, worldPlan, type WorldMode } from "./world";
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
  /** Core flow per link (L/s, + = from→to) for THIS timeline at the shown time; links absent = no flow data */
  flow?: FlowMap;
  /** |flow| that maps to full visual speed (from the same timeline's data) */
  flowScale?: number;
  /** established leaks only (see Leak): pipe and 0–1 intensity from data */
  leaks?: { ref: ComponentRef; intensity: number }[];
  /** play the one-off camera intro (Command Centre) */
  intro?: boolean;
  view?: SceneView;
};

const UP = new THREE.Vector3(0, 1, 0);
/** world-unit radius around a node centre where links do not take picks */
const NODE_CLEAR = 1.4;
const emph = (
  ref: ComponentRef,
  sel: ComponentRef | null,
  hov: ComponentRef | null,
  related: Set<ComponentRef>,
): ArchetypeProps["emphasis"] =>
  ref === sel ? "selected" : ref === hov ? "hover" : related.has(ref) ? "related" : "none";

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
      /** renderer counters: draw calls/triangles of the last frame, live GPU objects, shader programs */
      info() {
        return {
          drawCalls: gl.info.render.calls,
          triangles: gl.info.render.triangles,
          geometries: gl.info.memory.geometries,
          textures: gl.info.memory.textures,
          programs: gl.info.programs?.length ?? null,
          pixelRatio: gl.getPixelRatio(),
          frame: gl.info.render.frame,
        };
      },
      /** passive: rAF interval statistics for `ms` while the app's own loop runs (no extra renders) */
      async fps(ms = 5000) {
        const d: number[] = [];
        let last = performance.now();
        const end = last + ms;
        while (performance.now() < end) {
          await new Promise((r) => requestAnimationFrame(r));
          const now = performance.now();
          d.push(now - last);
          last = now;
        }
        d.sort((a, b) => a - b);
        const avg = d.reduce((s, x) => s + x, 0) / d.length;
        const worst = d.slice(Math.floor(d.length * 0.99));
        return {
          frames: d.length,
          avgFps: 1000 / avg,
          low1Fps: 1000 / (worst.reduce((s, x) => s + x, 0) / worst.length),
          p95Ms: d[Math.floor(d.length * 0.95)],
          maxMs: d[d.length - 1],
          renders: gl.info.render.frame,
        };
      },
      /** real-time run: orbit for `ms`, one render per animation frame; returns rAF interval statistics */
      async run(ms = 5000) {
        const d: number[] = [];
        let last = performance.now();
        const end = last + ms;
        while (performance.now() < end) {
          await new Promise((r) => requestAnimationFrame(r));
          const now = performance.now();
          d.push(now - last);
          last = now;
          camera.position.applyAxisAngle(UP, 0.004);
          camera.lookAt(0, 0, 0);
          gl.render(scene, camera);
        }
        d.sort((a, b) => a - b);
        const avg = d.reduce((s, x) => s + x, 0) / d.length;
        const worst = d.slice(Math.floor(d.length * 0.99));
        return {
          frames: d.length,
          avgFps: 1000 / avg,
          low1Fps: 1000 / (worst.reduce((s, x) => s + x, 0) / worst.length),
          p50Ms: d[d.length >> 1],
          p95Ms: d[Math.floor(d.length * 0.95)],
          p99Ms: d[Math.floor(d.length * 0.99)],
          maxMs: d[d.length - 1],
        };
      },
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

/** Lights, procedural environment (no external HDR), fog, shadows and the illustrative world around the network. */
function Atmosphere({
  network,
  layout,
  profile,
  view,
  shadows,
}: {
  network: Network;
  layout: Layout;
  profile: Profile;
  view: SceneView;
  /** real-time shadows (off on Low, and after adaptive degradation) */
  shadows: boolean;
}) {
  const { gl, scene, invalidate } = useThree();
  const extent = layout.extent;
  useEffect(() => {
    if (!profile.env) return;
    const pm = new THREE.PMREMGenerator(gl);
    const rt = pm.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = rt.texture;
    scene.environmentIntensity = 0.35;
    invalidate();
    return () => {
      scene.environment = null;
      rt.dispose();
      pm.dispose();
    };
  }, [gl, scene, profile.env, invalidate]);
  const schematic = view === "schematic";
  const [near, far] = schematic ? [extent * 40, extent * 80] : fogRange(extent);
  const mode: WorldMode = schematic ? "none" : view === "infrastructure" ? "full" : "ghost";
  const quality = profile.contactShadow >= 1024 ? 2 : profile.contactShadow > 0 ? 1 : 0;
  const sky = schematic ? "#0a0f14" : "#26313b";
  const shadowSize = shadows ? profile.contactShadow * 2 : 0;
  return (
    <>
      <color attach="background" args={[sky]} />
      <fog attach="fog" args={[sky, near, far]} />
      <hemisphereLight args={["#c3d3e2", "#3a3428", profile.env ? 0.55 : 1.0]} />
      <directionalLight
        position={[extent * 0.9, extent * 1.3, extent * 0.55]}
        intensity={2.3}
        color="#fff1dc"
        castShadow={shadowSize > 0}
        shadow-mapSize={[shadowSize || 1, shadowSize || 1]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.04}
        shadow-camera-left={-extent * 1.7}
        shadow-camera-right={extent * 1.7}
        shadow-camera-top={extent * 1.7}
        shadow-camera-bottom={-extent * 1.7}
        shadow-camera-near={1}
        shadow-camera-far={extent * 5}
      />
      <directionalLight position={[-extent, extent * 0.5, -extent]} intensity={0.5} color="#8fb0cf" />
      {schematic ? (
        <>
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.34, 0]}>
            <circleGeometry args={[extent * 8, 64]} />
            <meshStandardMaterial color="#0d1319" roughness={0.95} metalness={0} />
          </mesh>
          <gridHelper args={[extent * 3, 30, "#1e2934", "#151d26"]} position={[0, -0.32, 0]} />
        </>
      ) : (
        <World network={network} layout={layout} mode={mode} quality={quality} />
      )}
    </>
  );
}

const PIPE = { base: "#8b97a3", hover: "#bccad6", selected: "#73d0ea", related: "#a7c6d6" };

export function NetworkScene(p: SceneProps) {
  const { profile, motion } = useSettings();
  // drei <Html> mounted in the same commit as the Canvas can lose its first root while the event target attaches;
  // mount labels only after the Canvas exists, and after the intro.
  const [ready, setReady] = useState(false);
  const [introDone, setIntroDone] = useState(false);
  // adaptive quality: if the frame rate stays low, drop shadows and render at native resolution (one-way)
  const [degraded, setDegraded] = useState(false);
  const layout = useMemo(() => computeLayout(p.network), [p.network]);
  const sensorLinks = useMemo(
    () => new Set(p.network.links.filter((l) => l.flowSensor).map((l) => l.ref)),
    [p.network],
  );
  const groundY = -0.34;

  // relationships of the selection: a node's links and neighbours; a link's two end nodes
  const related = useMemo(() => {
    const r = new Set<ComponentRef>();
    if (!p.selected) return r;
    for (const l of p.network.links) {
      if (l.ref === p.selected) {
        r.add(l.from);
        r.add(l.to);
      } else if (l.from === p.selected || l.to === p.selected) {
        r.add(l.ref);
        r.add(l.from === p.selected ? l.to : l.from);
      }
    }
    return r;
  }, [p.selected, p.network]);

  const visual = useMemo(() => {
    const m = new Map<ComponentRef, PipeVisual>();
    const scale = p.flowScale ?? 1;
    for (const l of p.network.links) {
      const e = emph(l.ref, p.selected, p.hovered, related);
      const closed = p.closed?.has(l.ref) ?? false;
      const color =
        e === "selected"
          ? PIPE.selected
          : e === "hover"
            ? PIPE.hover
            : closed
              ? CLOSED_LINK
              : e === "related"
                ? PIPE.related
                : (p.linkColor?.get(l.ref) ?? PIPE.base);
      m.set(l.ref, { color, ...waterState(p.flow?.get(l.ref), closed, scale) });
    }
    return m;
  }, [p.network, p.selected, p.hovered, related, p.closed, p.linkColor, p.flow, p.flowScale]);

  const moving = [...visual.values()].some((v) => v.state === "flow" && v.speed !== 0);
  const animate = motion && (moving || (p.leaks?.length ?? 0) > 0);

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
  const plan = useMemo(() => worldPlan(p.network, layout), [p.network, layout]);
  const surface = (at: Vec3) => layout.groundAt(at[0], at[2]);
  const elbowMatrix = (c: Vec3, d1: Vec3, d2: Vec3, R: number) => {
    const D1 = new THREE.Vector3(...d1),
      D2 = new THREE.Vector3(...d2);
    const m = new THREE.Matrix4().makeBasis(D2.clone().negate(), D1.clone().cross(D2), D1.clone().negate());
    const o = new THREE.Vector3(...c).addScaledVector(D1, -R).addScaledVector(D2, R);
    return m.scale(new THREE.Vector3(R / 2.5, R / 2.5, R / 2.5)).setPosition(o);
  };
  const focus = p.selected
    ? (layout.nodes.get(p.selected) ?? layout.links.get(p.selected)?.mid ?? null)
    : null;
  const labels = p.showLabels && ready && introDone;
  // without labels, the hovered component alone is named
  const hoverName =
    !p.showLabels && ready && p.hovered
      ? (() => {
          const n = p.network.nodes.find((x) => x.ref === p.hovered);
          const l = p.network.links.find((x) => x.ref === p.hovered);
          return n ? `${n.type} ${n.id}` : l ? `${l.type === "pump" ? "pump" : "pipe"} ${l.id}` : null;
        })()
      : null;
  const hoverAt = p.hovered ? markerAt(p.hovered) : undefined;

  return (
    <Canvas
      frameloop={animate ? "always" : "demand"}
      dpr={degraded ? 1 : profile.dpr}
      gl={{ antialias: profile.antialias, preserveDrawingBuffer: false, powerPreference: "high-performance" }}
      camera={{ fov: 36, near: 0.5, far: 900 }}
      shadows={profile.contactShadow > 0 ? "soft" : false}
      onCreated={() => setReady(true)}
      onPointerMissed={() => p.onSelect(null)}
      data-testid="network-canvas"
      data-animating={animate ? "yes" : "no"}
      data-moving-pipes={[...visual.values()].filter((v) => v.speed !== 0).length}
      data-leaks={p.leaks?.length ?? 0}
      data-view={p.view ?? "infrastructure"}
      data-degraded={degraded ? "yes" : "no"}
    >
      {!degraded && profile.contactShadow > 0 && <PerformanceMonitor onDecline={() => setDegraded(true)} />}
      <Atmosphere
        network={p.network}
        layout={layout}
        profile={profile}
        view={p.view ?? "infrastructure"}
        shadows={!degraded}
      />
      <CameraRig
        extent={layout.extent}
        resetToken={p.resetToken}
        focus={focus}
        intro={p.intro ?? false}
        motion={motion}
        onIntroDone={() => setIntroDone(true)}
        plan={p.view === "schematic"}
      />
      <PerfProbe layout={layout} />
      {p.view === "underground" && (
        <Underground
          layout={layout}
          floorY={groundY - 4}
          top={Math.max(...[...layout.nodes.values()].map((n) => surface(n)))}
        />
      )}
      <Pipes
        network={p.network}
        layout={layout}
        visual={visual}
        motion={motion}
        view={p.view ?? "infrastructure"}
      />

      {p.network.links.map((l) => {
        const g = layout.links.get(l.ref)!;
        const e = emph(l.ref, p.selected, p.hovered, related);
        const Meter = ARCHETYPES.flow_meter.component,
          Elbow = ARCHETYPES.elbow.component;
        const main = g.segs[g.main]!;
        const qMain = new THREE.Quaternion().setFromUnitVectors(
          UP,
          new THREE.Vector3(main.b[0] - main.a[0], main.b[1] - main.a[1], main.b[2] - main.a[2]).normalize(),
        );
        const meterAt = alongMain(g, l.type === "pump" ? 0.7 : 0.5);
        return (
          <group key={l.ref} userData={{ ref: l.ref }}>
            {/* invisible (not drawn, still picked) thicker colliders, one per run; trimmed at node ends so node
                areas pick the node */}
            {g.segs.map((s, i) => {
              const d = new THREE.Vector3(s.b[0] - s.a[0], s.b[1] - s.a[1], s.b[2] - s.a[2]).normalize();
              const trimA = i === 0 ? NODE_CLEAR : 0,
                trimB = i === g.segs.length - 1 ? NODE_CLEAR : 0;
              const len = Math.max(0.2, s.len - trimA - trimB);
              const c = new THREE.Vector3(...s.a).addScaledVector(d, trimA + len / 2);
              return (
                <mesh
                  key={i}
                  position={c}
                  quaternion={new THREE.Quaternion().setFromUnitVectors(UP, d)}
                  visible={false}
                  {...pick(l.ref)}
                  userData={{ ref: l.ref }}
                >
                  <cylinderGeometry
                    args={[Math.max(0.7, g.radius * 1.8), Math.max(0.7, g.radius * 1.8), len, 8]}
                  />
                </mesh>
              );
            })}
            {/* selection / hover halo around every run of the pipe */}
            {(e === "selected" || e === "hover") &&
              g.segs.map((s, i) => {
                const d = new THREE.Vector3(s.b[0] - s.a[0], s.b[1] - s.a[1], s.b[2] - s.a[2]).normalize();
                return (
                  <mesh
                    key={`h${i}`}
                    position={[(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2, (s.a[2] + s.b[2]) / 2]}
                    quaternion={new THREE.Quaternion().setFromUnitVectors(UP, d)}
                    renderOrder={4}
                    raycast={() => null}
                  >
                    <cylinderGeometry args={[g.radius * 1.45, g.radius * 1.45, s.len, 24, 1, true]} />
                    <meshBasicMaterial
                      color={e === "selected" ? "#8fe3ff" : "#cfe6f2"}
                      transparent
                      opacity={e === "selected" ? 0.3 : 0.16}
                      depthWrite={false}
                      side={THREE.DoubleSide}
                    />
                  </mesh>
                );
              })}
            {g.elbows.map((b, i) => (
              <group key={`e${i}`} matrix={elbowMatrix(b.corner, b.d1, b.d2, b.R)} matrixAutoUpdate={false}>
                <Elbow tint={COLORS.pump} emphasis={e} />
              </group>
            ))}
            {sensorLinks.has(l.ref) && (
              <group position={meterAt} quaternion={qMain} {...pick(l.ref)}>
                <group rotation={[0, 0, Math.PI / 2]} scale={(g.radius * 1.2) / 0.42}>
                  <Meter tint={p.sensorTint.get(l.ref) ?? COLORS.observed} emphasis={e} />
                </group>
              </group>
            )}
            {labels && (
              <Label
                at={[g.mid[0], g.mid[1] + 1.4, g.mid[2]]}
                text={`${l.type === "pump" ? "pump" : "pipe"} ${l.id}`}
              />
            )}
          </group>
        );
      })}

      {plan.pumps.map((pu) => {
        const Pump = ARCHETYPES.pump.component,
          House = ARCHETYPES.pump_house.component;
        const e = emph(pu.ref, p.selected, p.hovered, related);
        return (
          <group key={pu.ref} userData={{ ref: pu.ref }}>
            {/* pump set's flow axis (+X) turned to the run's plan direction; it stays upright */}
            <group position={pu.at} rotation={[0, pu.yaw, 0]} scale={1.15} {...pick(pu.ref)}>
              <Pump tint={COLORS.pump} emphasis={e} />
            </group>
            <group
              position={[pu.at[0], surface(pu.at) + 0.02, pu.at[2]]}
              rotation={[0, pu.yaw, 0]}
              scale={PUMP_PIT.scale}
            >
              <House tint="#6c7a84" emphasis="none" />
            </group>
          </group>
        );
      })}

      {p.network.nodes.map((n) => {
        const at = layout.nodes.get(n.ref)!;
        const e = emph(n.ref, p.selected, p.hovered, related);
        const A = ARCHETYPES[n.type].component;
        const S = ARCHETYPES.pressure_sensor.component;
        const Chamber = ARCHETYPES.chamber.component;
        const tint =
          p.nodeColor?.get(n.ref) ??
          (n.type === "junction" ? COLORS.junction : n.type === "tank" ? COLORS.tank : COLORS.reservoir);
        const scale = n.type === "junction" ? 1.5 : n.type === "tank" ? 1.8 : 1.2;
        const ground = surface(at);
        return (
          <group key={n.ref} userData={{ ref: n.ref }}>
            <group position={at} {...pick(n.ref)}>
              <group scale={scale}>
                <A tint={tint} emphasis={e} />
              </group>
              {n.pressureSensor && (
                <group scale={1.4}>
                  <S tint={p.sensorTint.get(n.ref) ?? COLORS.observed} emphasis={e} />
                </group>
              )}
              {labels && (
                <Label
                  at={[0, n.type === "tank" ? 6 : n.pressureSensor ? 3.4 : ground - at[1] + 0.8, 0]}
                  text={`${n.type} ${n.id}`}
                  tone={n.pressureSensor ? "sensor" : undefined}
                />
              )}
            </group>
            {n.type === "junction" && p.view !== "schematic" && (
              <group position={[at[0], ground + 0.02, at[2]]}>
                <Chamber tint="#6b7480" emphasis="none" />
              </group>
            )}
            {n.type === "tank" && p.view !== "schematic" && (
              <TankTower at={at} ground={ground - 0.1} radius={1.1 * scale} />
            )}
          </group>
        );
      })}

      {(p.leaks ?? []).map((k) => {
        const g = layout.links.get(k.ref);
        return g ? (
          <Leak
            key={k.ref}
            at={g.mid}
            radius={g.radius}
            ground={surface(g.mid) - LAYOUT.trenchDepth}
            intensity={Math.max(0, Math.min(1, k.intensity))}
            particles={profile.leakParticles}
            motion={motion}
          />
        ) : null;
      })}

      {hoverName && hoverAt && <Label at={hoverAt} text={hoverName} />}

      {p.markers.map((m, i) => {
        const at = markerAt(m.ref);
        if (!at) return null;
        const color =
          m.kind === "truth" ? COLORS.truth : m.kind === "measure" ? COLORS.observed : COLORS.model;
        return (
          <group key={`${m.ref}-${m.kind}-${i}`} position={at}>
            <mesh rotation={[Math.PI / 2, 0, 0]}>
              <torusGeometry args={[0.9, 0.07, 8, 40]} />
              <meshBasicMaterial color={color} transparent opacity={m.kind === "model" ? 0.55 : 0.95} />
            </mesh>
            {ready && <Label at={[0, 0.9, 0]} text={m.label} tone={m.kind} />}
          </group>
        );
      })}
    </Canvas>
  );
}
