import type {
  FactDraftCandidate,
  PersonCandidate,
  PersonRequirement,
} from "@chengtou/contracts";

// 未识别的条件保留在原说明中，核对后才启用匹配。
export function personSuggestion({
  label,
  sourceNote,
}: Pick<FactDraftCandidate, "label" | "sourceNote">) {
  const parts = sourceNote.split(/[；;\n]/);
  function field(key: string) {
    const value =
      parts
        .map((s) => s.trim())
        .find((s) => s.startsWith(key + "：") || s.startsWith(key + ":"))
        ?.slice(key.length + 1)
        .trim() ?? "";
    return /^(无|不详|未提及|未要求)$|或|任选|以上/.test(value) ? "" : value;
  }
  const years = field("最低年限").match(/^(\d+)年?$/);
  return {
    role: label,
    certificates: field("证书").replaceAll("、", "，"),
    titleKeyword: field("职称"),
    minYears: years?.[1] ?? "",
    note: sourceNote,
  };
}

export type PersonAssignmentInput = Pick<
  PersonRequirement,
  "id" | "role" | "employeeId" | "status"
>;

export type PersonAssignmentSuggestion = {
  requirementId: string;
  candidate: PersonCandidate | null;
  reasons: string[];
  gaps: string[];
  /** 沿用已选定人员，不改派给其他岗位。 */
  kept: boolean;
};

/**
 * 已选定、资料变更待同步、或不再符合但仍占用该岗位的人员，优先保留。
 * 员工已从资信库删除的不保留，允许给该岗位重新推荐。
 */
export function hasPreservedSelection(
  requirement: PersonAssignmentInput,
): requirement is PersonAssignmentInput & { employeeId: string } {
  return (
    requirement.employeeId !== null &&
    (requirement.status === "selected" ||
      requirement.status === "employee_changed" ||
      requirement.status === "mismatch")
  );
}

function matchingPool(
  candidates: readonly PersonCandidate[],
  taken: ReadonlySet<string>,
) {
  return candidates.filter(
    (candidate) => candidate.matches && !taken.has(candidate.employeeId),
  );
}

function assignmentReasons(
  requirement: PersonAssignmentInput,
  candidate: PersonCandidate | null,
  kept: boolean,
): string[] {
  if (kept) return ["已有选择优先保留"];
  if (!candidate) return ["暂无未被其他岗位占用的人员"];
  if (!candidate.matches) {
    return ["没有同时符合全部已录入条件且未被占用的人员，按现有排序给出下一位"];
  }
  const reasons = ["符合已录入的证书、职称和年限条件"];
  if (candidate.role && candidate.role === requirement.role) {
    reasons.push("资信库岗位与投标角色一致");
  }
  if (candidate.yearsExperience !== null) {
    reasons.push(`工作年限 ${candidate.yearsExperience} 年`);
  }
  reasons.push("未与其他岗位重复推荐");
  return reasons;
}

function suggestionOf(
  requirement: PersonAssignmentInput,
  candidate: PersonCandidate | null,
  kept: boolean,
): PersonAssignmentSuggestion {
  return {
    requirementId: requirement.id,
    candidate,
    reasons: assignmentReasons(requirement, candidate, kept),
    gaps: candidate?.gaps ?? [],
    kept,
  };
}

/**
 * 按多岗位给出人员推荐：沿用已有选择，再把符合全部明确条件的人唯一分给各岗，
 * 候选顺序沿用单岗排序（符合条件、同岗位、经验较长）。只返回建议，不写入选定。
 */
export function suggestPersonAssignments(
  requirements: readonly PersonAssignmentInput[],
  candidatesByRequirement: Readonly<Record<string, readonly PersonCandidate[]>>,
): PersonAssignmentSuggestion[] {
  const taken = new Set<string>();
  const assigned = new Map<string, PersonAssignmentSuggestion>();
  for (const requirement of requirements) {
    if (!hasPreservedSelection(requirement)) continue;
    taken.add(requirement.employeeId);
    const candidates = candidatesByRequirement[requirement.id] ?? [];
    assigned.set(
      requirement.id,
      suggestionOf(
        requirement,
        candidates.find(
          (candidate) => candidate.employeeId === requirement.employeeId,
        ) ?? null,
        true,
      ),
    );
  }

  // 优先给候选少的岗位安排人员。没有空闲人选时，尝试给其他岗位换一位合格人选。
  // 已选人员不进候选池，调配只影响尚未采纳的建议。
  const roles = requirements
    .filter((row) => !assigned.has(row.id))
    .map((row) => ({
      row,
      pool: matchingPool(candidatesByRequirement[row.id] ?? [], taken),
    }))
    .sort((a, b) => a.pool.length - b.pool.length);
  const occupied = new Map<string, (typeof roles)[number]>();
  function match(role: (typeof roles)[number], visited: Set<string>): boolean {
    for (const person of role.pool) {
      if (visited.has(person.employeeId) || occupied.has(person.employeeId))
        continue;
      occupied.set(person.employeeId, role);
      assigned.set(role.row.id, suggestionOf(role.row, person, false));
      return true;
    }
    for (const person of role.pool) {
      const previous = occupied.get(person.employeeId);
      if (!previous || visited.has(person.employeeId)) continue;
      visited.add(person.employeeId);
      if (!match(previous, visited)) continue;
      occupied.set(person.employeeId, role);
      assigned.set(role.row.id, suggestionOf(role.row, person, false));
      return true;
    }
    return false;
  }
  for (const role of roles) match(role, new Set());
  for (const id of occupied.keys()) taken.add(id);

  return requirements.map((requirement) => {
    const current = assigned.get(requirement.id);
    if (current) return current;
    const pick =
      (candidatesByRequirement[requirement.id] ?? []).find(
        (candidate) => !taken.has(candidate.employeeId),
      ) ?? null;
    if (pick) taken.add(pick.employeeId);
    return suggestionOf(requirement, pick, false);
  });
}
