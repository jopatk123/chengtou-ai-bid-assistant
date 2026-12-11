import type { FactSheet } from "./facts";

/**
 * 人员要求（FR-FCT-03）：招标对某个投标角色的资格要求，
 * 以及从资信库选中的真人；人员事实只来自选中的员工，不由 AI 编造。
 */
export interface PersonRequirement {
  id: string;
  /** 投标角色，如「项目负责人」；同一项目内不重复。 */
  role: string;
  /** 要求的证书；选中的员工须全部具备。 */
  certificates: string[];
  /** 职称须包含的关键字；未要求为 `null`。 */
  titleKeyword: string | null;
  /** 最低工作年限；未要求为 `null`。 */
  minYears: number | null;
  note: string | null;
  /** 选中的资信库员工；未选为 `null`。 */
  employeeId: string | null;
  /** 选中时的员工姓名；员工已不在资信库时仍保留，用于提示。 */
  employeeName: string | null;
  /** 选中时写入事实表的人员条目；清除选择时一并移除。 */
  factItemIds: string[];
  status: PersonRequirementStatus;
  /** 当前不满足的资格要求；`status` 为 `selected` 时为空。 */
  gaps: string[];
  updatedAt: string;
}

/** 读取时按资信库当前内容推导，不入库。 */
export type PersonRequirementStatus =
  | "unselected"
  | "selected"
  /** 选中的员工已不在资信库。 */
  | "employee_missing"
  /** 员工资料已变更，人员事实需重新同步。 */
  | "employee_changed"
  /** 员工资料变更后已不满足资格要求。 */
  | "mismatch";

export interface PersonSelectionState {
  requirements: PersonRequirement[];
}

/** 资信库员工作为候选；只带非敏感字段。 */
export interface PersonCandidate {
  employeeId: string;
  name: string;
  role: string | null;
  title: string | null;
  education: string | null;
  major: string | null;
  yearsExperience: number | null;
  certificates: string[];
  matches: boolean;
  gaps: string[];
}

/** 省略 `id` 表示新增，填写则按该 ID 覆盖。 */
export interface SavePersonRequirementRequest {
  id?: string;
  role: string;
  certificates: string[];
  titleKeyword: string | null;
  minYears: number | null;
  note: string | null;
}

export type SavePersonRequirementResult =
  | { status: "saved"; state: PersonSelectionState }
  /** 填写了 `id` 但要求已不存在。 */
  | { status: "not_found" }
  | {
      status: "invalid";
      reason:
        | "malformed"
        | "name_required"
        | "field_too_long"
        | "number_invalid"
        | "list_invalid"
        | "duplicate_role";
    };

export interface DeletePersonRequirementRequest {
  requirementId: string;
  /** 事实表当前版本；用于在删除要求时一并移除它写入的人员事实。 */
  expectedFactVersion: number;
}

export type DeletePersonRequirementResult =
  | { status: "deleted"; state: PersonSelectionState; sheet: FactSheet }
  | { status: "not_found" }
  | { status: "conflict"; sheet: FactSheet };

export interface SelectPersonRequest {
  requirementId: string;
  employeeId: string;
  expectedFactVersion: number;
}

export type SelectPersonResult =
  | { status: "selected"; state: PersonSelectionState; sheet: FactSheet }
  /** 要求或资信库员工已不存在。 */
  | { status: "not_found" }
  /** 员工不满足资格要求，不写入事实表。 */
  | { status: "mismatch"; gaps: string[] }
  /** 事实表里已有同名的人工条目，不覆盖。 */
  | { status: "label_taken"; label: string }
  | { status: "conflict"; sheet: FactSheet };

export interface ClearPersonSelectionRequest {
  requirementId: string;
  expectedFactVersion: number;
}

export type ClearPersonSelectionResult =
  | { status: "cleared"; state: PersonSelectionState; sheet: FactSheet }
  | { status: "not_found" }
  | { status: "conflict"; sheet: FactSheet };
