import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

/** Display settings (local to this browser): graphics quality and animation. No GPU auto-detection: the renderer
 * string is shown for information only, the user chooses the profile. */
export type Quality = "high" | "balanced" | "low";
export type MotionPref = "system" | "on" | "off";

export type Profile = {
  dpr: number | [number, number];
  antialias: boolean;
  /** procedural studio environment for metal reflections (one-off PMREM bake) */
  env: boolean;
  /** contact-shadow texture size; 0 = none. Rendered once (static scene), not per frame. */
  contactShadow: number;
  /** maximum leak particles per leak */
  leakParticles: number;
};
export const PROFILES: Record<Quality, Profile> = {
  high: { dpr: [1, 2], antialias: true, env: true, contactShadow: 1024, leakParticles: 160 },
  balanced: { dpr: [1, 1.5], antialias: true, env: true, contactShadow: 512, leakParticles: 80 },
  low: { dpr: 1, antialias: false, env: false, contactShadow: 0, leakParticles: 24 },
};
export const QUALITY_TEXT: Record<Quality, string> = {
  high: "High: full resolution on high-DPI screens, environment reflections, soft contact shadows",
  balanced: "Balanced (default): capped resolution, reflections, lighter shadows",
  low: "Low: for integrated graphics; native resolution without anti-aliasing, no reflections or shadows",
};

const QK = "aquascope3d.quality",
  MK = "aquascope3d.motion";
const read = <T extends string>(k: string, ok: readonly T[], d: T): T => {
  const v = localStorage.getItem(k) as T | null;
  return v && ok.includes(v) ? v : d;
};
const reducedQuery = () => window.matchMedia("(prefers-reduced-motion: reduce)");

type Ctx = {
  quality: Quality;
  setQuality: (q: Quality) => void;
  motionPref: MotionPref;
  setMotionPref: (m: MotionPref) => void;
  /** effective: animations allowed */
  motion: boolean;
  profile: Profile;
};
const SettingsCtx = createContext<Ctx | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [quality, setQ] = useState<Quality>(() => read(QK, ["high", "balanced", "low"], "balanced"));
  const [motionPref, setM] = useState<MotionPref>(() => read(MK, ["system", "on", "off"], "system"));
  const [reduced, setReduced] = useState(() => reducedQuery().matches);
  useEffect(() => {
    const q = reducedQuery();
    const f = () => setReduced(q.matches);
    q.addEventListener("change", f);
    return () => q.removeEventListener("change", f);
  }, []);
  const motion = motionPref === "on" || (motionPref === "system" && !reduced);
  useEffect(() => {
    document.documentElement.dataset.motion = motion ? "on" : "off";
  }, [motion]);
  const v = useMemo<Ctx>(
    () => ({
      quality,
      setQuality: (q) => {
        localStorage.setItem(QK, q);
        setQ(q);
      },
      motionPref,
      setMotionPref: (m) => {
        localStorage.setItem(MK, m);
        setM(m);
      },
      motion,
      profile: PROFILES[quality],
    }),
    [quality, motionPref, motion],
  );
  return <SettingsCtx.Provider value={v}>{children}</SettingsCtx.Provider>;
}

const FALLBACK: Ctx = {
  quality: "balanced",
  setQuality: () => {},
  motionPref: "system",
  setMotionPref: () => {},
  motion: false,
  profile: PROFILES.balanced,
};
/** Outside a provider (isolated component tests) the scene uses Balanced with animation off. */
export const useSettings = () => useContext(SettingsCtx) ?? FALLBACK;

/** Header control: native <details> popover, keyboard accessible. */
/** `children`: extra settings of the page using it, shown first */
export function DisplaySettings({ children }: { children?: React.ReactNode }) {
  const s = useSettings();
  const [renderer, setRenderer] = useState<string | null>(null);
  return (
    <details
      className="display-settings"
      onToggle={(e) => {
        if ((e.target as HTMLDetailsElement).open)
          setRenderer(
            String(
              (window as unknown as { __AQ3D_PERF__?: { renderer: string } }).__AQ3D_PERF__?.renderer ?? "",
            ),
          );
      }}
    >
      <summary title="Graphics quality and animation">Display</summary>
      <div className="ds-pop" role="group" aria-label="Display settings">
        {children}
        <fieldset>
          <legend>Graphics quality</legend>
          {(["high", "balanced", "low"] as const).map((q) => (
            <label key={q} title={QUALITY_TEXT[q]}>
              <input type="radio" name="quality" checked={s.quality === q} onChange={() => s.setQuality(q)} />{" "}
              {QUALITY_TEXT[q].split(":")[0]}
              <small>{QUALITY_TEXT[q].split(": ")[1]}</small>
            </label>
          ))}
        </fieldset>
        <fieldset>
          <legend>Animation</legend>
          {(
            [
              ["system", "Follow system setting"],
              ["on", "On"],
              ["off", "Off (everything still works)"],
            ] as const
          ).map(([m, t]) => (
            <label key={m}>
              <input
                type="radio"
                name="motion"
                checked={s.motionPref === m}
                onChange={() => s.setMotionPref(m)}
              />{" "}
              {t}
            </label>
          ))}
          <small data-testid="motion-state">Animation is {s.motion ? "on" : "off"}.</small>
        </fieldset>
        {renderer && (
          <p className="foot">
            Graphics adapter reported by the browser: <code>{renderer}</code>. The profile is not chosen
            automatically.
          </p>
        )}
      </div>
    </details>
  );
}
