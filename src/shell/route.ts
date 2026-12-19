import { useEffect, useState } from "react";
import { pipeIdFromHash } from "../damage/geometry";

/** The 3D twin (home), the five judge experiences and the existing Operator Exercise. `phase` = directive phase that builds it. */
export const ROUTES = [
  { id: "twin", label: "3D Twin", phase: 0 },
  { id: "command", label: "Command Centre", phase: 1 },
  { id: "lab", label: "Fault Laboratory", phase: 2 },
  { id: "investigation", label: "Investigation", phase: 3 },
  { id: "interventions", label: "Interventions", phase: 4 },
  { id: "evidence", label: "Evidence Centre", phase: 5 },
  { id: "exercise", label: "Operator Exercise", phase: 0 },
  /** deep link `#pipe/<core pipe id>`: isolated inspection of one pipe; not a nav tab */
  { id: "pipe", label: "Pipe inspection", phase: 0 },
] as const;
export type RouteId = (typeof ROUTES)[number]["id"];

const current = (): RouteId => {
  if (pipeIdFromHash(location.hash) !== null) return "pipe";
  const h = location.hash.replace(/^#\/?/, "");
  return ROUTES.find((r) => r.id === h && r.id !== "pipe")?.id ?? "twin";
};

/** The canonical Core pipe id of a `#pipe/<id>` deep link (null otherwise). Ids are never array indices. */
export const currentPipeId = (): string | null => pipeIdFromHash(location.hash);

/** Re-renders on every hash change, so moving from one pipe to another is a new selection, never stale state. */
export function usePipeId(): string | null {
  const [id, setId] = useState(currentPipeId);
  useEffect(() => {
    const f = () => setId(currentPipeId());
    addEventListener("hashchange", f);
    return () => removeEventListener("hashchange", f);
  }, []);
  return id;
}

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
