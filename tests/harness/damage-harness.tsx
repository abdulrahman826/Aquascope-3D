/* Visual test harness (dev server only; not part of the build): renders the real PipeDamage component with the real Core
 * damage fixtures (tests/unit/fixtures/core-damage-truth.json). ?type=<fixture key>&status=suspected|confirmed|none */
import { Canvas, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { PipeDamage } from "../../src/damage/PipeDamage";
import { outward } from "../../src/damage/geometry";
import { parseDamageTruth } from "../../src/damage/record";
import fixtures from "../unit/fixtures/core-damage-truth.json";

const q = new URLSearchParams(location.search);
const type = q.get("type") ?? "longitudinal_crack";
const mode = q.get("mode") ?? "confirmed";
const D = 254;
const rec =
  mode === "confirmed" ? parseDamageTruth((fixtures as Record<string, unknown>)[type]).record : null;

function Probe() {
  const { scene, camera, gl } = useThree();
  useEffect(() => {
    const names: string[] = [];
    scene.traverse((o) => o.name && names.push(o.name));
    const o = outward(rec?.circumferentialDeg.value ?? 0);
    camera.position.set(0.12, o[1] * 0.45, o[2] * 0.45);
    camera.lookAt(0, 0, 0);
    (window as unknown as Record<string, unknown>).__probe = {
      names,
      calls: gl.info.render.calls,
      tris: gl.info.render.triangles,
      ready: true,
    };
  });
  return null;
}
createRoot(document.getElementById("root")!).render(
  <Canvas camera={{ fov: 36, near: 0.01, far: 100 }} gl={{ preserveDrawingBuffer: true }}>
    <color attach="background" args={["#10161c"]} />
    <ambientLight intensity={1.4} />
    <directionalLight position={[2, 3, 2]} intensity={1.6} />
    <PipeDamage diameterMm={D} record={rec} suspected={mode === "suspected"} waterTint="#56c2e0" />
    <OrbitControls />
    <Probe />
  </Canvas>,
);
