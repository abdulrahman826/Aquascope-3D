import { OrbitControls } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import type { Vec3 } from "./layout";

const INTRO_KEY = "aquascope3d.intro.v1";
const ease = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);

type Tween = {
  p0: THREE.Vector3;
  p1: THREE.Vector3;
  t0: THREE.Vector3;
  t1: THREE.Vector3;
  start: number;
  dur: number;
  fog?: [number, number, number, number];
};

/** home framing; `k` > 1 backs off on tall (portrait) viewports so the whole network stays in view */
export const homePose = (e: number, k = 1) => ({
  pos: new THREE.Vector3(e * 0.66, e * 1.0, e * 1.5).multiplyScalar(k),
  target: new THREE.Vector3(0, 0, 0),
});
/** plan view for the schematic: from above, slightly tilted so orbiting stays natural */
export const planPose = (e: number, k = 1) => ({
  pos: new THREE.Vector3(0, e * 3.0 * k, e * 0.45 * k),
  target: new THREE.Vector3(0, 0, 0),
});
export const fogRange = (e: number): [number, number] => [e * 2.2, e * 5.2];

/** Orbit controls plus short eased camera moves: a one-off intro (once per browser session, skipped by any input),
 * focusing the selected component, and Reset view. With animation off, poses are set instantly and nothing moves on
 * its own. */
export function CameraRig({
  extent,
  resetToken,
  focus,
  intro,
  motion,
  onIntroDone,
  plan = false,
}: {
  plan?: boolean;
  extent: number;
  resetToken: number;
  focus: Vec3 | null;
  intro: boolean;
  motion: boolean;
  onIntroDone: () => void;
}) {
  const ctl = useRef<OrbitControlsImpl>(null);
  const { camera, invalidate, scene } = useThree();
  const aspect = useThree((s) => s.size.width / Math.max(1, s.size.height));
  const k = Math.max(1, 0.95 / aspect);
  const tw = useRef<Tween | null>(null);

  const go = (pos: THREE.Vector3, target: THREE.Vector3, dur: number, fog?: Tween["fog"]) => {
    const c = ctl.current;
    if (!c) return;
    if (!motion || dur <= 0) {
      camera.position.copy(pos);
      c.target.copy(target);
      c.update();
      invalidate();
      return;
    }
    tw.current = {
      p0: camera.position.clone(),
      p1: pos.clone(),
      t0: c.target.clone(),
      t1: target.clone(),
      start: performance.now(),
      dur,
      ...(fog ? { fog } : {}),
    };
    invalidate();
  };

  // first placement, intro, reset
  const first = useRef(true);
  useEffect(() => {
    const h = homePose(extent, k);
    const playIntro = first.current && intro && motion && !sessionStorage.getItem(INTRO_KEY);
    first.current = false;
    if (playIntro) {
      sessionStorage.setItem(INTRO_KEY, "1");
      const from = h.pos
        .clone()
        .applyAxisAngle(new THREE.Vector3(0, 1, 0), -0.75)
        .multiplyScalar(1.45);
      camera.position.copy(from);
      ctl.current?.target.set(0, 0, 0);
      ctl.current?.update();
      const [n, f] = fogRange(extent);
      go(h.pos, h.target, 2000, [extent * 0.6, extent * 1.6, n, f]);
    } else {
      go(h.pos, h.target, resetToken > 0 ? 650 : 0);
      onIntroDone();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on reset / extent change only
  }, [resetToken, extent]);

  // switching to / from the schematic plan view
  const firstPlan = useRef(true);
  useEffect(() => {
    if (firstPlan.current) {
      firstPlan.current = false;
      if (!plan) return;
    }
    const h = plan ? planPose(extent, k) : homePose(extent, k);
    go(h.pos, h.target, 650);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the view changes
  }, [plan]);

  // focus the selected component: keep the viewing direction, move the orbit target, come a little closer
  useEffect(() => {
    const c = ctl.current;
    if (!focus || !c || !motion) return;
    const target = new THREE.Vector3(...focus);
    const off = camera.position.clone().sub(c.target);
    const dist = Math.min(off.length(), Math.max(18, extent * 0.75));
    go(target.clone().add(off.setLength(dist)), target, 700);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the focused point changes
  }, [focus?.[0], focus?.[1], focus?.[2]]);

  useFrame(() => {
    const t = tw.current,
      c = ctl.current;
    if (!t || !c) return;
    const k = Math.min(1, (performance.now() - t.start) / t.dur);
    const e = ease(k);
    camera.position.lerpVectors(t.p0, t.p1, e);
    c.target.lerpVectors(t.t0, t.t1, e);
    if (t.fog && scene.fog instanceof THREE.Fog) {
      scene.fog.near = t.fog[0] + (t.fog[2] - t.fog[0]) * e;
      scene.fog.far = t.fog[1] + (t.fog[3] - t.fog[1]) * e;
    }
    c.update();
    if (k >= 1) {
      if (t.fog) onIntroDone();
      tw.current = null;
    }
    invalidate();
  });

  const skip = () => {
    const t = tw.current;
    if (!t) return;
    tw.current = null;
    if (t.fog && scene.fog instanceof THREE.Fog) {
      scene.fog.near = t.fog[2];
      scene.fog.far = t.fog[3];
      onIntroDone();
    }
    invalidate();
  };
  useEffect(() => {
    window.addEventListener("keydown", skip);
    return () => window.removeEventListener("keydown", skip);
  });

  return (
    <OrbitControls
      ref={ctl}
      makeDefault
      enableDamping={false}
      minDistance={6}
      maxDistance={extent * 4}
      maxPolarAngle={Math.PI * 0.47}
      onStart={skip}
    />
  );
}
