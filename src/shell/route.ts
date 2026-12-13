import { useEffect, useState } from "react";

/** The 3D twin (home), the five judge experiences and the existing Operator Exercise. `phase` = directive phase that builds it. */
export const ROUTES = [
  { id: "twin", label: "3D Twin", phase: 0 },
  { id: "command", label: "Command Centre", phase: 1 },
  { id: "lab", label: "Fault Laboratory", phase: 2 },
  { id: "investigation", label: "Investigation", phase: 3 },
  { id: "interventions", label: "Interventions", phase: 4 },
  { id: "evidence", label: "Evidence Centre", phase: 5 },
  { id: "exercise", label: "Operator Exercise", phase: 0 },
] as const;
export type RouteId = (typeof ROUTES)[number]["id"];

const current = (): RouteId => {
  const h = location.hash.replace(/^#\/?/, "");
  return ROUTES.find((r) => r.id === h)?.id ?? "twin";
};

/** Hash routing (static hosting, no server rewrites, no router dependency). */
export function useRoute(): RouteId {
  const [route, setRoute] = useState(current);
  useEffect(() => {
    const f = () => setRoute(current());
    addEventListener("hashchange", f);
    return () => removeEventListener("hashchange", f);
  }, []);
  return route;
}
