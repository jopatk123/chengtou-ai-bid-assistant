import type {
  PersonRequirementStatus,
  PersonSelectionState,
} from "@chengtou/contracts";
import { queryOptions } from "@tanstack/react-query";
import type { TodoItem, TodoKind } from "./viewModels";

/** 键挂在 workbench 前缀下，事实或项目状态变化后的既有失效会一并刷新人员选择。 */
export function personSelectionOptions(projectId: string) {
  return queryOptions({
    queryKey: ["workbench", projectId, "personSelection"] as const,
    queryFn: () => window.projects.readPersonSelection(projectId),
    refetchOnMount: "always" as const,
  });
}

/** 某个角色要求下的资信库候选；多岗推荐与选择对话框共用这份查询。 */
export function personCandidatesOptions(
  projectId: string,
  requirementId: string,
) {
  return queryOptions({
    queryKey: [
      "workbench",
      projectId,
      "personCandidates",
      requirementId,
    ] as const,
    queryFn: () =>
      window.projects.listPersonCandidates(projectId, requirementId),
    enabled: requirementId.length > 0,
  });
}

const TODO_META: Record<
  Exclude<PersonRequirementStatus, "selected">,
  { kind: TodoKind; title: string }
> = {
  unselected: { kind: "missing", title: "尚未选定人员" },
  employee_missing: { kind: "missing", title: "选中的员工已不在资信库" },
  employee_changed: { kind: "stale", title: "员工资料已变更，需重新同步" },
  mismatch: { kind: "stale", title: "选中的员工不再符合资格要求" },
};

/** 未选定合格人员的角色进入待办（FR-FCT-03）；已选定的角色不产生待办。 */
export function toPersonTodos(state: PersonSelectionState): TodoItem[] {
  return state.requirements.flatMap((requirement) => {
    if (requirement.status === "selected") return [];
    const meta = TODO_META[requirement.status];
    return [
      {
        id: `person-${requirement.id}`,
        kind: meta.kind,
        title: `${requirement.role}：${meta.title}`,
        origin: requirement.gaps.length
          ? `人员选择 · ${requirement.gaps.join("；")}`
          : "人员选择",
        step: "facts" as const,
      },
    ];
  });
}
