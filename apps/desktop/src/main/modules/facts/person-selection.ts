import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { SQLOutputValue } from "node:sqlite";
import type {
  ClearPersonSelectionRequest,
  ClearPersonSelectionResult,
  DeletePersonRequirementRequest,
  DeletePersonRequirementResult,
  FactItem,
  FactSheet,
  LibraryEmployee,
  PersonCandidate,
  PersonRequirement,
  PersonRequirementStatus,
  PersonSelectionState,
  SaveFactSheetRequest,
  SavePersonRequirementResult,
  SelectPersonRequest,
  SelectPersonResult,
} from "@chengtou/contracts";
import { withProject } from "../../infra/db/project-transaction";
import { hasTable } from "../../infra/db/table-columns";
import { listLibraryEmployees } from "../library/employees";
import { entryId } from "../library/field-rules";
import { optionalText, parseStringArray } from "../library/row-values";
import { applyFactSheetSave, readFactSheetFromDatabase } from "./fact-sheet";
import { normalizeFactSheetRequest } from "./fact-sheet-request";
import { personGaps, type PersonQualification } from "./person-match";
import { normalizeSavePersonRequirementRequest } from "./person-requirement-request";

/** 人员事实写入的分组标题；已存在同名分组时沿用。 */
const PERSON_GROUP_TITLE = "人员配置";

const COLUMNS =
  "id, role, certificates_json, title_keyword, min_years, note, employee_id, employee_name, employee_updated_at, fact_item_ids_json, sort_order, updated_at";

type Row = Record<string, SQLOutputValue>;

/** 选中员工后写入事实表的人员条目；缺值按「省略」处理，不由 AI 补全。 */
const PERSON_FACT_FIELDS: {
  label: string;
  value: (employee: LibraryEmployee) => string | null;
}[] = [
  { label: "姓名", value: (employee) => employee.name },
  { label: "职称", value: (employee) => employee.title },
  { label: "学历", value: (employee) => employee.education },
  { label: "专业", value: (employee) => employee.major },
  {
    label: "工作年限",
    value: (employee) =>
      employee.yearsExperience === null
        ? null
        : String(employee.yearsExperience),
  },
  {
    label: "证书",
    value: (employee) =>
      employee.certificates.length ? employee.certificates.join("、") : null,
  },
];

function readEmployees(libraryFile: string): Map<string, LibraryEmployee> {
  return new Map(
    listLibraryEmployees(libraryFile).map((employee) => [
      employee.id,
      employee,
    ]),
  );
}

function readRows(db: DatabaseSync): Row[] {
  if (!hasTable(db, "person_requirement")) return [];
  return db
    .prepare(
      `SELECT ${COLUMNS} FROM person_requirement ORDER BY sort_order, id`,
    )
    .all() as Row[];
}

function readRow(db: DatabaseSync, id: string): Row | undefined {
  return readRows(db).find((row) => String(row.id) === id);
}

function qualificationOf(row: Row): PersonQualification {
  return {
    certificates: parseStringArray(row.certificates_json),
    titleKeyword: optionalText(row.title_keyword),
    minYears:
      row.min_years === null || row.min_years === undefined
        ? null
        : Number(row.min_years),
  };
}

/** 选中的员工是否仍可用：按资信库当前内容推导，不入库。 */
function selectionStatus(
  requirement: PersonQualification & { employeeId: string | null },
  employeeUpdatedAt: unknown,
  employees: Map<string, LibraryEmployee>,
): { status: PersonRequirementStatus; gaps: string[] } {
  if (!requirement.employeeId) return { status: "unselected", gaps: [] };
  const employee = employees.get(requirement.employeeId);
  if (!employee)
    return { status: "employee_missing", gaps: ["选中的员工已不在资信库"] };
  const gaps = personGaps(requirement, employee);
  if (gaps.length) return { status: "mismatch", gaps };
  if (employee.updatedAt !== optionalText(employeeUpdatedAt))
    return { status: "employee_changed", gaps: [] };
  return { status: "selected", gaps: [] };
}

function toRequirement(
  row: Row,
  employees: Map<string, LibraryEmployee>,
): PersonRequirement {
  const qualification = qualificationOf(row);
  const employeeId = optionalText(row.employee_id);
  const { status, gaps } = selectionStatus(
    { ...qualification, employeeId },
    row.employee_updated_at,
    employees,
  );
  return {
    id: String(row.id),
    role: String(row.role),
    certificates: [...qualification.certificates],
    titleKeyword: qualification.titleKeyword,
    minYears: qualification.minYears,
    note: optionalText(row.note),
    employeeId,
    employeeName: optionalText(row.employee_name),
    factItemIds: parseStringArray(row.fact_item_ids_json),
    status,
    gaps,
    updatedAt: String(row.updated_at),
  };
}

function readState(
  db: DatabaseSync,
  employees: Map<string, LibraryEmployee>,
): PersonSelectionState {
  return {
    requirements: readRows(db).map((row) => toRequirement(row, employees)),
  };
}

export function readPersonSelection(
  folder: string,
  libraryFile: string,
): PersonSelectionState {
  const employees = readEmployees(libraryFile);
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    db.exec("BEGIN");
    return readState(db, employees);
  } finally {
    db.close();
  }
}

/** 资信库员工作为候选；满足资格要求的排在前面。 */
export function listPersonCandidates(
  folder: string,
  libraryFile: string,
  requirementId: unknown,
): PersonCandidate[] {
  const id = entryId(requirementId);
  if (!id) throw new Error("人员要求编号无效。");
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  let role: string;
  let qualification: PersonQualification;
  try {
    db.exec("BEGIN");
    const row = readRow(db, id);
    if (!row) throw new Error("人员要求已不存在，请重新读取。");
    role = String(row.role);
    qualification = qualificationOf(row);
  } finally {
    db.close();
  }
  return listLibraryEmployees(libraryFile)
    .map((employee) => {
      const gaps = personGaps(qualification, employee);
      return {
        employeeId: employee.id,
        name: employee.name,
        role: employee.role,
        title: employee.title,
        education: employee.education,
        major: employee.major,
        yearsExperience: employee.yearsExperience,
        certificates: employee.certificates,
        matches: gaps.length === 0,
        gaps,
      };
    })
    .sort(
      (a, b) =>
        Number(b.matches) - Number(a.matches) ||
        Number(b.role === role) - Number(a.role === role) ||
        (b.yearsExperience ?? -1) - (a.yearsExperience ?? -1) ||
        a.name.localeCompare(b.name, "zh-Hans-CN"),
    );
}

function toRequestItem(item: FactItem): SaveFactSheetRequest["items"][number] {
  return {
    id: item.id,
    groupId: item.groupId,
    label: item.label,
    value: item.value,
    valueStrategy: item.valueStrategy,
    sourceKind: item.sourceKind,
    sourceRef: item.sourceRef,
  };
}

/** 去掉本次要求此前写入的人员条目后的整表请求。 */
function removalPlan(
  sheet: FactSheet,
  ownedItemIds: readonly string[],
): SaveFactSheetRequest {
  const owned = new Set(ownedItemIds);
  return {
    expectedVersion: sheet.version,
    groups: sheet.groups.map(({ id, title }) => ({ id, title })),
    items: sheet.items.filter((item) => !owned.has(item.id)).map(toRequestItem),
  };
}

type SelectionPlan =
  | { status: "ready"; request: SaveFactSheetRequest; itemIds: string[] }
  | { status: "label_taken"; label: string };

/**
 * 移除旧条目并写入新选中员工的人员条目；与同分组其他条目重名时不覆盖。
 * 人员条目只走事实表唯一的保存路径，版本、状态和顺序规则不在这里重复。
 */
function selectionPlan(
  sheet: FactSheet,
  ownedItemIds: readonly string[],
  role: string,
  employee: LibraryEmployee,
): SelectionPlan {
  const request = removalPlan(sheet, ownedItemIds);
  const existingGroup = request.groups.find(
    (candidate) => candidate.title.trim() === PERSON_GROUP_TITLE,
  );
  const group = existingGroup ?? {
    id: randomUUID(),
    title: PERSON_GROUP_TITLE,
  };
  if (!existingGroup) request.groups.push(group);
  const taken = new Set(
    request.items
      .filter((item) => item.groupId === group.id)
      .map((item) => item.label),
  );
  const fields = PERSON_FACT_FIELDS.map(({ label, value }) => ({
    label: `${role}${label}`,
    value: value(employee),
  }));
  const clash = fields.find((field) => taken.has(field.label));
  if (clash) return { status: "label_taken", label: clash.label };

  const note = `资信库 · 员工「${employee.name.slice(0, 40)}」`;
  const itemIds: string[] = [];
  for (const field of fields) {
    const id = randomUUID();
    itemIds.push(id);
    request.items.push({
      id,
      groupId: group.id,
      label: field.label,
      value: field.value,
      valueStrategy: field.value === null ? "omit" : "inherit",
      sourceKind: "credential",
      sourceRef: { note },
    });
  }
  return { status: "ready", request, itemIds };
}

type Applied =
  | { status: "written"; sheet: FactSheet }
  | { status: "conflict"; sheet: FactSheet };

function applyPlan(db: DatabaseSync, request: SaveFactSheetRequest): Applied {
  const result = applyFactSheetSave(db, normalizeFactSheetRequest(request));
  return result.status === "conflict"
    ? { status: "conflict", sheet: result.sheet }
    : { status: "written", sheet: result.sheet };
}

function saveSelection(
  db: DatabaseSync,
  requirementId: string,
  employee: LibraryEmployee | null,
  itemIds: readonly string[],
): void {
  db.prepare(
    `UPDATE person_requirement
       SET employee_id=?, employee_name=?, employee_updated_at=?, fact_item_ids_json=?, updated_at=?
     WHERE id=?`,
  ).run(
    employee?.id ?? null,
    employee?.name ?? null,
    employee?.updatedAt ?? null,
    JSON.stringify(itemIds),
    new Date().toISOString(),
    requirementId,
  );
}

function expectedVersion(value: unknown): number {
  if (!Number.isSafeInteger(value) || Number(value) < 0)
    throw new Error("人员选择请求无效。");
  return Number(value);
}

export function savePersonRequirement(
  folder: string,
  libraryFile: string,
  request: unknown,
): SavePersonRequirementResult {
  const normalized = normalizeSavePersonRequirementRequest(request);
  if (normalized.status === "invalid") return normalized;
  const { requirement } = normalized;
  const employees = readEmployees(libraryFile);
  return withProject(folder, (db) => {
    const rows = readRows(db);
    const existing = requirement.id
      ? rows.find((row) => String(row.id) === requirement.id)
      : undefined;
    if (requirement.id && !existing) return { status: "not_found" };
    if (
      rows.some(
        (row) =>
          String(row.role) === requirement.role &&
          String(row.id) !== requirement.id,
      )
    )
      return { status: "invalid", reason: "duplicate_role" };

    const now = new Date().toISOString();
    const id = requirement.id ?? randomUUID();
    if (existing) {
      db.prepare(
        `UPDATE person_requirement
           SET role=?, certificates_json=?, title_keyword=?, min_years=?, note=?, updated_at=?
         WHERE id=?`,
      ).run(
        requirement.role,
        JSON.stringify(requirement.certificates),
        requirement.titleKeyword,
        requirement.minYears,
        requirement.note,
        now,
        id,
      );
      // 角色名变了，已写入的人员事实条目名称随之更新；更新不成则清除选择，不留旧口径。
      const employeeId = optionalText(existing.employee_id);
      if (String(existing.role) !== requirement.role && employeeId) {
        const sheet = readFactSheetFromDatabase(db);
        const ownedItemIds = parseStringArray(existing.fact_item_ids_json);
        const employee = employees.get(employeeId) ?? null;
        const plan = employee
          ? selectionPlan(sheet, ownedItemIds, requirement.role, employee)
          : null;
        if (plan?.status === "ready" && employee) {
          const applied = applyPlan(db, plan.request);
          if (applied.status === "written") {
            saveSelection(db, id, employee, plan.itemIds);
            db.prepare("UPDATE project SET updated_at=?").run(now);
            return { status: "saved", state: readState(db, employees) };
          }
        }
        applyPlan(db, removalPlan(readFactSheetFromDatabase(db), ownedItemIds));
        saveSelection(db, id, null, []);
      }
    } else {
      const sortOrder = rows.length
        ? Math.max(...rows.map((row) => Number(row.sort_order))) + 1
        : 0;
      db.prepare(
        `INSERT INTO person_requirement (
           id, role, certificates_json, title_keyword, min_years, note,
           employee_id, employee_name, employee_updated_at, fact_item_ids_json,
           sort_order, updated_at
         ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      ).run(
        id,
        requirement.role,
        JSON.stringify(requirement.certificates),
        requirement.titleKeyword,
        requirement.minYears,
        requirement.note,
        null,
        null,
        null,
        "[]",
        sortOrder,
        now,
      );
    }
    db.prepare("UPDATE project SET updated_at=?").run(now);
    return { status: "saved", state: readState(db, employees) };
  });
}

export function deletePersonRequirement(
  folder: string,
  libraryFile: string,
  request: DeletePersonRequirementRequest,
): DeletePersonRequirementResult {
  const requirementId = entryId(request?.requirementId);
  if (!requirementId) throw new Error("人员选择请求无效。");
  const version = expectedVersion(request?.expectedFactVersion);
  const employees = readEmployees(libraryFile);
  return withProject(folder, (db) => {
    const row = readRow(db, requirementId);
    if (!row) return { status: "not_found" };
    const requirement = toRequirement(row, employees);
    const sheet = readFactSheetFromDatabase(db);
    if (sheet.version !== version) return { status: "conflict", sheet };
    const applied = applyPlan(db, removalPlan(sheet, requirement.factItemIds));
    if (applied.status === "conflict") return applied;
    db.prepare("DELETE FROM person_requirement WHERE id=?").run(requirementId);
    db.prepare("UPDATE project SET updated_at=?").run(new Date().toISOString());
    return {
      status: "deleted",
      state: readState(db, employees),
      sheet: applied.sheet,
    };
  });
}

export function selectPerson(
  folder: string,
  libraryFile: string,
  request: SelectPersonRequest,
): SelectPersonResult {
  const requirementId = entryId(request?.requirementId);
  const employeeId = entryId(request?.employeeId);
  if (!requirementId || !employeeId) throw new Error("人员选择请求无效。");
  const version = expectedVersion(request?.expectedFactVersion);
  const employees = readEmployees(libraryFile);
  const employee = employees.get(employeeId);
  if (!employee) return { status: "not_found" };
  return withProject(folder, (db) => {
    const row = readRow(db, requirementId);
    if (!row) return { status: "not_found" };
    const requirement = toRequirement(row, employees);
    const gaps = personGaps(requirement, employee);
    if (gaps.length) return { status: "mismatch", gaps };
    const sheet = readFactSheetFromDatabase(db);
    if (sheet.version !== version) return { status: "conflict", sheet };
    const plan = selectionPlan(
      sheet,
      requirement.factItemIds,
      requirement.role,
      employee,
    );
    if (plan.status === "label_taken") return plan;
    const applied = applyPlan(db, plan.request);
    if (applied.status === "conflict") return applied;
    saveSelection(db, requirementId, employee, plan.itemIds);
    return {
      status: "selected",
      state: readState(db, employees),
      sheet: applied.sheet,
    };
  });
}

export function clearPersonSelection(
  folder: string,
  libraryFile: string,
  request: ClearPersonSelectionRequest,
): ClearPersonSelectionResult {
  const requirementId = entryId(request?.requirementId);
  if (!requirementId) throw new Error("人员选择请求无效。");
  const version = expectedVersion(request?.expectedFactVersion);
  const employees = readEmployees(libraryFile);
  return withProject(folder, (db) => {
    const row = readRow(db, requirementId);
    if (!row) return { status: "not_found" };
    const requirement = toRequirement(row, employees);
    const sheet = readFactSheetFromDatabase(db);
    if (sheet.version !== version) return { status: "conflict", sheet };
    const applied = applyPlan(db, removalPlan(sheet, requirement.factItemIds));
    if (applied.status === "conflict") return applied;
    saveSelection(db, requirementId, null, []);
    return {
      status: "cleared",
      state: readState(db, employees),
      sheet: applied.sheet,
    };
  });
}
