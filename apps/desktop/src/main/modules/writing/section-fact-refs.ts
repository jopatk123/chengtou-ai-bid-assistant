import type { DatabaseSync } from "node:sqlite";
import { dependenciesAreCurrent } from "../dependencies/dependency";
import type { SectionFactRef } from "./section-model-material";

/** 候选记下的事实引用是否仍是这些事实的当前版本；采用和待复核都按这个口径判断。 */
export function factRefsAreCurrent(
  db: DatabaseSync,
  refs: readonly SectionFactRef[],
): boolean {
  return dependenciesAreCurrent(
    db,
    refs.map(({ factId, version }) => ({
      type: "fact" as const,
      id: factId,
      version,
    })),
  );
}
