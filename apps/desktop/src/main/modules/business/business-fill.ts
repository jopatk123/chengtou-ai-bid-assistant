import { qualificationConflict } from "./construction-credentials";
import { proofFields } from "./business-proofs";
import { conditionalFields } from "./conditional-fields";
import { clauseFields, isClause, clauseDraft } from "./business-clauses";
import { formIdentifiers, formValue, tenderBlocks } from "./tender-forms";
import { personnelAuthorities } from "./personnel";
import { syncPricingFields, isBidPrice } from "./pricing-fields";
import type { DatabaseSync } from "node:sqlite";
import type {
  BusinessChapterState,
  BusinessFieldValue,
  BusinessFillState,
  BusinessManualItem,
  BusinessValueSource,
} from "@chengtou/contracts";
import { withProject } from "../../infra/db/project-transaction";
import {
  interruptAbandonedBusinessFillRuns,
  latestBusinessFillRun,
  latestCompletedBusinessFillRun,
} from "./business-fill-runs";
import {
  attachmentFileKey,
  confirmedPurchaser,
  matchKey,
  purchaserSalutation,
  readAuthorities,
  type AuthorityEntry,
} from "./business-authorities";
import {
  loadCredentialLibrary,
  localToday,
  resolveCredentialField,
  type CredentialLibrarySnapshot,
} from "./credential-resolver";
import {
  dropDependencies,
  readDependencies,
  rebaseOwnerDependencies,
  replaceDependencies,
  staleOwners,
} from "../dependencies/dependency";
import { libraryPath } from "../library/library-location";
import {
  readFieldRows,
  writeFieldsSidecar,
  type FieldRow,
} from "../template/template-field-sidecar";
import { readTemplateSummaryFromDatabase } from "../template/template-read";
import { prepareBusinessFillMaterial } from "./business-fill-material";
import { ruleFillUnresolvedReason } from "./business-rule-tables";

const workerId = "business-fill-reader";

function valueOf(row: FieldRow): string | undefined {
  if (!row.value_json) return undefined;
  try {
    const parsed: unknown = JSON.parse(String(row.value_json));
    return typeof parsed === "string" ? parsed : undefined;
  } catch {
    return undefined;
  }
}

function imageIds(row: FieldRow): string[] | undefined {
  if (!row.image_ids_json) return undefined;
  try {
    const parsed: unknown = JSON.parse(String(row.image_ids_json));
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === "string")
      : undefined;
  } catch {
    return undefined;
  }
}

function value(row: FieldRow, reviewIds: Set<string>): BusinessFieldValue {
  return {
    fieldId: String(row.id),
    ...(isClause(row) && { clauseText: String(row.instruction) }),
    ...(row.shared_group_key &&
      row.signature !== 1 &&
      row.fill_by !== "manual" &&
      row.status !== "stale" && {
        sharedGroupKey: String(row.shared_group_key),
      }),
    name: String(row.name),
    chapterId: String(row.chapter_id),
    status: String(row.status) as BusinessFieldValue["status"],
    fillBy: String(row.fill_by),
    kind: String(row.kind),
    ...(valueOf(row) !== undefined && { value: valueOf(row) }),
    ...(row.value_source && {
      source: String(row.value_source) as BusinessValueSource,
    }),
    ...(imageIds(row)?.length && { imageIds: imageIds(row) }),
    ...(row.unresolved_reason && {
      unresolvedReason: String(row.unresolved_reason),
    }),
    ...(row.na_reason && { naReason: String(row.na_reason) }),
    signature: row.signature === 1,
    required: row.required === 1,
    ...(row.status === "filled" &&
      reviewIds.has(String(row.id)) && { needsReview: true }),
  };
}

/** 人工事项：签章、人工填写、无法确定与缺附件，集中列出，不伪装成已填。 */
function manualItems(rows: FieldRow[]): BusinessManualItem[] {
  return rows
    .filter((row) => row.status !== "na" && row.status !== "filled")
    .map((row) => ({
      fieldId: String(row.id),
      name: String(row.name),
      chapterId: String(row.chapter_id),
      reason:
        row.signature === 1
          ? "签章位，需人工在原位盖章或签字"
          : isBidPrice(row)
            ? "请在报价区确认总价，分项和特殊单位请逐项核对。"
            : row.status === "unresolved"
              ? String(row.unresolved_reason ?? "无法确定取值")
              : String(row.fill_by) === "manual"
                ? "人工字段，需人工填写"
                : String(row.kind) === "attachment"
                  ? "附件字段，需从资信库选择图片"
                  : "待 AI 出候选或人工核对",
    }));
}

/** 按底稿章节顺序汇总审核用的逐章统计，含没有字段的章节。 */
function chapterStates(
  chapters: { id: string; title: string }[],
  rows: BusinessFieldValue[],
): BusinessChapterState[] {
  return chapters.map((chapter) => {
    const own = rows.filter((row) => row.chapterId === chapter.id);
    const filled = own.filter(
      (row) => row.status === "filled" && !row.needsReview,
    ).length;
    const na = own.filter((row) => row.status === "na").length;
    return {
      id: chapter.id,
      title: chapter.title,
      total: own.length,
      filled,
      na,
      pending: own.length - filled - na,
    };
  });
}

/** 只读状态：逐章统计、值、人工事项、统计与最近一次 AI 运行。 */
export function readBusinessFill(folder: string): BusinessFillState {
  return withProject(folder, (db) => {
    const summary = readTemplateSummaryFromDatabase(db);
    interruptAbandonedBusinessFillRuns(db, workerId, Date.now());
    const prepared = prepareBusinessFillMaterial(folder);
    const completed = latestCompletedBusinessFillRun(db);
    // 没有待 AI 处理的字段时沿用上次成功的指纹，已填完的结果不该显示成过期。
    const reviewKey =
      prepared.status === "ready"
        ? prepared.reviewKey
        : (completed?.reviewKey ?? null);
    const current = !!reviewKey && completed?.reviewKey === reviewKey;
    const rows =
      summary?.status === "confirmed"
        ? clauseFields(
            db,
            summary.id,
            conditionalFields(db, summary.id, readFieldRows(db, summary.id)),
          )
        : summary
          ? readFieldRows(db, summary.id)
          : [];
    const reviewIds = new Set(staleOwners(db, "template_field"));
    if (summary?.status === "confirmed") {
      proofFields(db, summary.id, reviewIds, rows, false);
    }
    const values = rows.map((row) => value(row, reviewIds));
    const reviewFieldIds = values
      .filter((item) => item.needsReview)
      .map((item) => item.fieldId);
    return {
      confirmed: summary?.status === "confirmed",
      authorityResolved: values.filter(
        (item) =>
          item.status === "filled" &&
          item.source &&
          ["credential", "tender", "fact"].includes(item.source),
      ).length,
      chapters: summary ? chapterStates(summary.chapters, values) : [],
      values,
      manual: manualItems(rows),
      reviewFieldIds,
      stats: {
        total: rows.length,
        filled: rows.filter((row) => row.status === "filled").length,
        unresolved: rows.filter((row) => row.status === "unresolved").length,
        na: rows.filter((row) => row.status === "na").length,
      },
      latest: latestBusinessFillRun(db),
      reviewKey,
      suggestions: !completed ? "none" : current ? "current" : "stale",
    };
  });
}

/** 与资质业绩无关的附件：仍按文件名模糊匹配，兼容旧资料。 */
function fallbackAttachmentImages(
  fieldName: string,
  snapshot: CredentialLibrarySnapshot,
): string[] {
  const key = attachmentFileKey(fieldName);
  if (!key) return [];
  return snapshot.assets
    .filter((asset) => {
      const candidate = attachmentFileKey(asset.name);
      return (
        candidate.length > 0 &&
        (candidate.includes(key) || key.includes(candidate))
      );
    })
    .map((asset) => asset.id)
    .filter((id, index, ids) => ids.indexOf(id) === index)
    .slice(0, 8);
}

/** 最优先的权威条目：readAuthorities 已按优先级排序。 */
function authorityFor(
  name: string,
  entries: AuthorityEntry[],
): AuthorityEntry | undefined {
  const key = matchKey(name);
  return entries.find((entry) => matchKey(entry.label) === key);
}

function setValue(
  db: DatabaseSync,
  id: string,
  next: {
    value?: string | null;
    source?: BusinessValueSource;
    status?: string;
    imageIds?: string[];
    reason?: string | null;
  },
  stamp: string,
): void {
  db.prepare(
    `UPDATE template_field
     SET value_json=?,value_source=?,image_ids_json=?,status=?,unresolved_reason=?,
         version=version+1,updated_at=? WHERE id=?`,
  ).run(
    next.value === undefined || next.value === null
      ? null
      : JSON.stringify(next.value),
    next.source ?? null,
    next.imageIds?.length ? JSON.stringify(next.imageIds) : null,
    next.status ?? "pending",
    next.reason ?? null,
    stamp,
    id,
  );
}

/**
 * 幂等取值：只清掉上次直取的值，再按 user > credential > tender > fact 逐字段对位。
 * 人工字段、签章位、待复核与报价不动；资质业绩按本地匹配优先回填，无关附件保留文件名兼容。
 */
export function resolveBusinessAuthorities(
  folder: string,
  db: DatabaseSync,
): number {
  const summary = readTemplateSummaryFromDatabase(db);
  if (!summary) throw new Error("还没有投标模板，请先导入商务底稿。");
  if (summary.status !== "confirmed")
    throw new Error("字段清单尚未确认，请先确认字段清单。");
  const stamp = new Date().toISOString();
  const rows = clauseFields(
    db,
    summary.id,
    conditionalFields(db, summary.id, readFieldRows(db, summary.id)),
    stamp,
  );
  const form = formIdentifiers(db, tenderBlocks(db, summary.id));
  // 刷新不能代替用户复核，保留待复核字段的原值和上游版本。
  const reviewIds = new Set(staleOwners(db, "template_field"));
  const snapshot = loadCredentialLibrary(libraryPath());
  const today = localToday();
  const entries = readAuthorities(db, snapshot);
  const purchaser = confirmedPurchaser(db);
  const team = personnelAuthorities(db, rows, reviewIds);
  let resolved = 0;
  for (const row of rows) {
    const id = String(row.id);
    if (row.status === "na" || isBidPrice(row)) continue;
    if (
      reviewIds.has(id) ||
      row.status === "stale" ||
      row.value_source === "user" ||
      row.signature === 1 ||
      (row.fill_by === "manual" &&
        (!formValue(form, String(row.context)) ||
          String(row.manual_keys).includes("fillBy")))
    )
      continue;
    const name = String(row.name);
    if (isClause(row)) {
      if (!row.value_json)
        setValue(db, id, { ...clauseDraft(row), status: "filled" }, stamp);
      continue;
    }
    const fixed = formValue(form, String(row.context));
    if (fixed) {
      setValue(
        db,
        id,
        { value: fixed, source: "tender", status: "filled" },
        stamp,
      );
      replaceDependencies(db, { type: "template_field", id }, []);
      resolved++;
      continue;
    }
    const person = team.get(id);
    if (person) {
      // 人员表缺少证书或职称时留待核对，也不能借用其他人员的同名字段。
      if (!person.value?.trim()) continue;
      setValue(
        db,
        id,
        { value: person.value, source: "fact", status: "filled" },
        stamp,
      );
      replaceDependencies(
        db,
        { type: "template_field", id },
        person.dependencies,
      );
      resolved++;
      continue;
    }
    const credential = resolveCredentialField(
      name,
      String(row.kind),
      snapshot,
      today,
    );
    if (credential.kind === "fill") {
      setValue(
        db,
        id,
        {
          value: credential.value,
          source: "credential",
          status: "filled",
          imageIds: credential.imageIds,
        },
        stamp,
      );
      replaceDependencies(db, { type: "template_field", id }, []);
      resolved++;
      continue;
    }
    if (credential.kind === "unresolved") {
      setValue(
        db,
        id,
        { status: "unresolved", reason: credential.reason },
        stamp,
      );
      replaceDependencies(db, { type: "template_field", id }, []);
      continue;
    }
    if (row.kind === "attachment") {
      const ids = fallbackAttachmentImages(name, snapshot);
      const conflict =
        name === "资质证书" &&
        qualificationConflict(
          authorityFor("资质等级", entries)?.value ?? "",
          snapshot.assets.filter((a) => ids.includes(a.id)).map((a) => a.name),
        );
      if (conflict)
        setValue(db, id, { status: "unresolved", reason: conflict }, stamp);
      else if (ids.length)
        setValue(
          db,
          id,
          {
            value: `【已附 ${ids.length} 张图片】`,
            source: "credential",
            status: "filled",
            imageIds: ids,
          },
          stamp,
        );
      else
        setValue(
          db,
          id,
          { status: "unresolved", reason: "资信库里没有对应图片" },
          stamp,
        );
      // 附件来自资料库，不在项目库依赖体系内。
      replaceDependencies(db, { type: "template_field", id }, []);
      continue;
    }
    const salutation = purchaserSalutation(name, row.context);
    const found = salutation ? purchaser : authorityFor(name, entries);
    if (salutation && !found) {
      setValue(
        db,
        id,
        {
          status: "unresolved",
          reason: "请确认唯一的采购人或手动指定收函单位。",
        },
        stamp,
      );
      replaceDependencies(db, { type: "template_field", id }, []);
      continue;
    }
    if (found) {
      setValue(
        db,
        id,
        { value: found.value, source: found.source, status: "filled" },
        stamp,
      );
      // 只登记这条值真正引用的上游；资信库等非项目库来源不登记依赖。
      replaceDependencies(
        db,
        { type: "template_field", id },
        found.dependency ? [found.dependency] : [],
      );
      resolved++;
      continue;
    }
    replaceDependencies(db, { type: "template_field", id }, []);
    if (
      ["credential", "tender", "fact", "rule"].includes(
        String(row.value_source),
      )
    )
      setValue(db, id, { status: "pending" }, stamp);
    if (row.fill_by === "rule")
      setValue(
        db,
        id,
        {
          status: "unresolved",
          reason: ruleFillUnresolvedReason(db),
        },
        stamp,
      );
  }
  syncPricingFields(folder, db, stamp);
  propagateSharedGroups(db, summary.id, stamp);
  writeFieldsSidecar(db, folder, summary.id);
  return resolved;
}

/** 同名同义字段共用一个值：组内任一字段有值，就同步到同组其他字段。 */
export function propagateSharedGroups(
  db: DatabaseSync,
  templateId: string,
  stamp: string,
  editedId?: string,
): void {
  const rows = readFieldRows(db, templateId);
  const groups = new Map<string, FieldRow[]>();
  for (const row of rows)
    if (
      row.shared_group_key &&
      row.signature !== 1 &&
      row.fill_by !== "manual" &&
      row.status !== "stale"
    )
      groups.set(String(row.shared_group_key), [
        ...(groups.get(String(row.shared_group_key)) ?? []),
        row,
      ]);
  if (!groups.size) return;
  const reviewIds = new Set(staleOwners(db, "template_field"));
  for (const group of groups.values()) {
    const source =
      group.find((row) => row.id === editedId) ??
      group.find((row) => row.value_source === "user" && row.status !== "na") ??
      group.find((row) => row.value_json && reviewIds.has(String(row.id))) ??
      group.find((row) => row.value_json && row.status !== "na");
    if (!source) continue;
    for (const row of group) {
      if (row.id === source.id || row.status === "na") continue;
      if (
        source.id !== editedId &&
        (reviewIds.has(String(row.id)) ||
          (row.value_json === source.value_json &&
            row.value_source === source.value_source &&
            row.image_ids_json === source.image_ids_json))
      )
        continue;
      setValue(
        db,
        String(row.id),
        {
          value: valueOf(source),
          source: source.value_source
            ? (String(source.value_source) as BusinessValueSource)
            : undefined,
          imageIds: imageIds(source),
          status: source.value_json ? "filled" : "pending",
        },
        stamp,
      );
      // 共用组的其它字段复制同一份上游依赖，值变时复核范围也一致。
      replaceDependencies(
        db,
        { type: "template_field", id: String(row.id) },
        readDependencies(db, {
          type: "template_field",
          id: String(source.id),
        }),
      );
    }
  }
}

/** 运行期间用户可能已改值；写回前再读一遍，不覆盖人工、签章、报价和待复核。 */
function canApplyAiFill(
  row: FieldRow | undefined,
  reviewIds: Set<string>,
): row is FieldRow {
  if (!row) return false;
  if (reviewIds.has(String(row.id))) return false;
  if (row.status === "na" || row.status === "stale") return false;
  if (row.signature === 1 || row.fill_by !== "ai") return false;
  if (isBidPrice(row) || row.value_source === "user") return false;
  return true;
}

/** 运行 AI 取值后的写回；只处理本次材料里的字段，不碰人工与权威值。 */
export function applyBusinessFillValues(
  db: DatabaseSync,
  folder: string,
  values: { fieldId: string; value: string | null; reason: string }[],
  fieldIds: Set<string>,
): number {
  const summary = readTemplateSummaryFromDatabase(db);
  if (!summary) throw new Error("投标模板已不存在。");
  const stamp = new Date().toISOString();
  const rows = new Map(
    conditionalFields(db, summary.id, readFieldRows(db, summary.id)).map(
      (row) => [String(row.id), row],
    ),
  );
  const reviewIds = new Set(staleOwners(db, "template_field"));
  let applied = 0;
  for (const item of values) {
    if (!fieldIds.has(item.fieldId)) continue;
    const row = rows.get(item.fieldId);
    if (!canApplyAiFill(row, reviewIds)) continue;
    setValue(
      db,
      item.fieldId,
      isClause(row)
        ? { ...clauseDraft(row, item.value), status: "filled" }
        : item.value === null
          ? { status: "unresolved", reason: item.reason }
          : { value: item.value, source: "ai", status: "filled" },
      stamp,
    );
    // AI 候选由人工核对，不随解析或事实版本自动失效。
    dropDependencies(db, "template_field", [item.fieldId]);
    applied++;
  }
  propagateSharedGroups(db, summary.id, stamp);
  writeFieldsSidecar(db, folder, summary.id);
  return applied;
}

/** 人工兜底：用户直接改一个字段的值；传 null 表示清空并回到待处理。 */
export function setBusinessFieldValue(
  folder: string,
  fieldId: string,
  input: string | null,
): BusinessFillState {
  if (input !== null) {
    if (typeof input !== "string" || !input.trim() || input.length > 4000)
      throw new Error("字段值须在 1 到 4000 字之间。");
  }
  withProject(folder, (db) => {
    const summary = readTemplateSummaryFromDatabase(db);
    if (!summary) throw new Error("还没有投标模板。");
    if (summary.status !== "confirmed")
      throw new Error("字段清单尚未确认，请先确认字段清单。");
    if (fieldId.startsWith("biz-"))
      clauseFields(
        db,
        summary.id,
        conditionalFields(db, summary.id, readFieldRows(db, summary.id)),
        new Date().toISOString(),
      );
    const row = db
      .prepare(
        "SELECT id,status FROM template_field WHERE id=? AND template_id=?",
      )
      .get(fieldId, summary.id) as { id: string; status: string } | undefined;
    if (!row) throw new Error("字段不存在或已不属于当前模版。");
    if (row.status === "na")
      throw new Error("不适用的字段请先撤销不适用标记。");
    const stamp = new Date().toISOString();
    setValue(
      db,
      fieldId,
      input === null
        ? { status: "pending" }
        : { value: input.trim(), source: "user", status: "filled" },
      stamp,
    );
    // 人工接管：该字段不再随上游版本待复核。
    dropDependencies(db, "template_field", [fieldId]);
    propagateSharedGroups(db, summary.id, stamp, fieldId);
    writeFieldsSidecar(db, folder, summary.id);
  });
  return readBusinessFill(folder);
}

/**
 * 审核时标记「不适用」：须给理由并清掉已有值；撤销时回到待处理，
 * 让权威取值或 AI 候选能重新填。不需要撤销整份字段清单的确认。
 */
export function setBusinessFieldNa(
  folder: string,
  fieldId: string,
  reason: string | null,
): BusinessFillState {
  if (reason !== null) {
    if (
      typeof reason !== "string" ||
      !reason.trim() ||
      reason.trim().length > 200
    )
      throw new Error("不适用原因须在 1 到 200 字之间。");
  }
  withProject(folder, (db) => {
    const summary = readTemplateSummaryFromDatabase(db);
    if (!summary) throw new Error("还没有投标模板。");
    if (summary.status !== "confirmed")
      throw new Error("字段清单尚未确认，请先确认字段清单。");
    if (fieldId.startsWith("biz-"))
      clauseFields(
        db,
        summary.id,
        conditionalFields(db, summary.id, readFieldRows(db, summary.id)),
        new Date().toISOString(),
      );
    const row = db
      .prepare(
        "SELECT id,status FROM template_field WHERE id=? AND template_id=?",
      )
      .get(fieldId, summary.id) as { id: string; status: string } | undefined;
    if (!row) throw new Error("字段不存在或已不属于当前模版。");
    const stamp = new Date().toISOString();
    db.prepare(
      `UPDATE template_field
       SET status=?,na_reason=?,value_json=NULL,value_source=NULL,
           image_ids_json=NULL,unresolved_reason=NULL,
           version=version+1,updated_at=? WHERE id=?`,
    ).run(
      reason === null ? "pending" : "na",
      reason === null ? null : reason.trim(),
      stamp,
      fieldId,
    );
    dropDependencies(db, "template_field", [fieldId]);
    // 撤销不适用时把共用组里已有的值同步回来，省人工重填。
    if (reason === null) {
      db.prepare(
        "UPDATE template_field SET manual_keys=json_insert(manual_keys,'$[#]','applicability') WHERE id=? AND manual_keys NOT LIKE '%applicability%'",
      ).run(fieldId);
      propagateSharedGroups(db, summary.id, stamp);
    }
    writeFieldsSidecar(db, folder, summary.id);
  });
  return readBusinessFill(folder);
}

/**
 * 人工确认当前值仍可用（M2-02-07）：按上游当前版本重记依赖，
 * 上游已不可用时解除这条依赖，不改字段值、不清其它字段。
 */
export function reviewBusinessField(
  folder: string,
  fieldId: string,
): BusinessFillState {
  withProject(folder, (db) => {
    const summary = readTemplateSummaryFromDatabase(db);
    if (!summary) throw new Error("还没有投标模板。");
    if (summary.status !== "confirmed")
      throw new Error("字段清单尚未确认，请先确认字段清单。");
    const row = db
      .prepare("SELECT id FROM template_field WHERE id=? AND template_id=?")
      .get(fieldId, summary.id) as { id: string } | undefined;
    if (!row) throw new Error("字段不存在或已不属于当前模版。");
    rebaseOwnerDependencies(db, { type: "template_field", id: fieldId });
    db.prepare("UPDATE project SET updated_at=?").run(new Date().toISOString());
  });
  return readBusinessFill(folder);
}

/** 供界面在发送前展示材料；不改数据。 */
export function readBusinessFillMaterial(folder: string) {
  const prepared = prepareBusinessFillMaterial(folder);
  if (prepared.status !== "ready") return prepared;
  return {
    status: "ready" as const,
    reviewKey: prepared.reviewKey,
    materialBytes: prepared.materialBytes,
    data: prepared.data,
  };
}
