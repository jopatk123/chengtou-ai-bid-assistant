import { STEP_KEYS, type StepKey } from "@chengtou/contracts";

export type Route =
  | { name: "projects" }
  | { name: "workbench"; projectId: string; step?: StepKey }
  | { name: "library" }
  | { name: "tasks" }
  | { name: "settings" }
  | { name: "gallery" };

const SIMPLE_ROUTES = [
  "projects",
  "library",
  "tasks",
  "settings",
  "gallery",
] as const;

function isStepKey(value: string | undefined): value is StepKey {
  return (STEP_KEYS as readonly string[]).includes(value ?? "");
}

export function parseRoute(hash: string): Route {
  const [head, id, step] = hash.replace(/^#\/?/, "").split("/");
  if (head === "workbench" && id) {
    try {
      const projectId = decodeURIComponent(id);
      return isStepKey(step)
        ? { name: "workbench", projectId, step }
        : { name: "workbench", projectId };
    } catch {
      return { name: "projects" };
    }
  }
  const simple = SIMPLE_ROUTES.find((name) => name === head);
  return { name: simple ?? "projects" };
}

export function formatRoute(route: Route): string {
  if (route.name !== "workbench") return `#/${route.name}`;
  const base = `#/workbench/${encodeURIComponent(route.projectId)}`;
  return route.step ? `${base}/${route.step}` : base;
}
