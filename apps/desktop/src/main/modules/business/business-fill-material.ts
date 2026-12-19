import { conditionalFields } from "./conditional-fields";
import { clauseFields, isClause } from "./business-clauses";
import { formIdentifiers, formValue, tenderBlocks } from "./tender-forms";
import { personnelAuthorities } from "./personnel";
import { isBidPrice } from "./pricing-fields";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { BusinessFillMaterial } from "@chengtou/contracts";
import {
  authorityMaterial,
  purchaserSalutation,
  matchKey,
  readAuthorities,
} from "./business-authorities";
import {
  credentialLocksField,
  loadCredentialLibrary,
  localToday,
} from "./credential-resolver";
import { staleOwners } from "../dependencies/dependency";
import { libraryPath } from "../library/library-location";
import {
  buildMessages,
  maxContextChars,
  outputSchema,
} from "../../../../../../packages/prompts/src/business.fill/v1";
import { readFieldRows } from "../template/template-field-sidecar";
import { readTemplateSummaryFromDatabase } from "../template/template-read";

const MAX_MATERIAL_BYTES = 48_000;

export type BusinessFillBlocked = {
  status: "blocked";
  reason:
    | "template_required"
    | "template_unconfirmed"
    | "field_required"
    | "material_limit";
};

export type BusinessFillRequest = {
  status: "ready";
  reviewKey: string;
  materialJson: string;
  messages: ReturnType<typeof buildMessages>;
  fieldIds: Set<string>;
  materialBytes: number;
  data: BusinessFillMaterial;
};

export type BusinessFillValue = {
  fieldId: string;
  value: string | null;
  reason: string;
};

export type CheckedBusinessFillReply =
  | { status: "ready"; values: BusinessFillValue[] }
  | { status: "invalid"; reason: string };

function clip(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > maxContextChars
    ? flat.slice(0, maxContextChars) + "…"
    : flat;
}

/**
 * 准备一次 AI 取值的材料：只有需要 AI 出候选的字段，加上可用的权威条目。
 * 已由权威数据定值的字段、人工字段、签章位、附件、本地资信命中或 blocked 的字段都不进材料。
 */
export function prepareBusinessFillMaterial(
  folder: string,
): BusinessFillRequest | BusinessFillBlocked {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    db.exec("BEGIN");
    const summary = readTemplateSummaryFromDatabase(db);
    if (!summary) return { status: "blocked", reason: "template_required" };
    if (summary.status !== "confirmed")
      return { status: "blocked", reason: "template_unconfirmed" };

    const rows = clauseFields(
      db,
      summary.id,
      conditionalFields(db, summary.id, readFieldRows(db, summary.id)),
    );
    const form = formIdentifiers(db, tenderBlocks(db, summary.id));
    const chapterIds = new Set(summary.chapters.map((chapter) => chapter.id));
    const reviewIds = new Set(staleOwners(db, "template_field"));
    const team = personnelAuthorities(db, rows, reviewIds);
    const targets = rows.filter(
      (row) =>
        !team.has(String(row.id)) &&
        !formValue(form, String(row.context)) &&
        !isBidPrice(row) &&
        !purchaserSalutation(String(row.name), row.context) &&
        !reviewIds.has(String(row.id)) &&
        row.status !== "na" &&
        row.status !== "stale" &&
        row.fill_by === "ai" &&
        row.signature !== 1 &&
        row.kind !== "attachment" &&
        chapterIds.has(String(row.chapter_id)) &&
        (!row.value_json ||
          ["credential", "tender", "fact", "rule"].includes(
            String(row.value_source),
          )),
    );
    if (!targets.length) return { status: "blocked", reason: "field_required" };

    const snapshot = loadCredentialLibrary(libraryPath());
    const today = localToday();
    const authorityEntries = readAuthorities(db, snapshot);
    // 同名字段已有权威值时不必再问模型：这类字段在取值阶段就已写回。
    const byLabel = new Map<string, string>();
    for (const entry of authorityEntries)
      if (!byLabel.has(matchKey(entry.label)))
        byLabel.set(matchKey(entry.label), entry.value);
    // 共用位置只请求一个候选，应用时统一传播，避免同一编号出现多个答案。
    const seenGroups = new Set<string>();
    const fields = targets
      .filter((row) => !credentialLocksField(String(row.name), snapshot, today))
      .filter((row) => !byLabel.has(matchKey(String(row.name))))
      .filter((row) => {
        if (!row.shared_group_key) return true;
        const key = String(row.shared_group_key);
        if (seenGroups.has(key)) return false;
        seenGroups.add(key);
        return true;
      })
      .map((row) => ({
        id: String(row.id),
        chapterId: String(row.chapter_id),
        name: String(row.name),
        context: isClause(row)
          ? String(row.instruction)
          : clip(String(row.context ?? "")),
      }));
    if (!fields.length) return { status: "blocked", reason: "field_required" };

    const data: BusinessFillMaterial = {
      version: "business-fill-material:v1",
      chapters: summary.chapters.map((chapter) => ({
        id: chapter.id,
        title: chapter.title,
      })),
      fields,
      authorities: authorityMaterial(authorityEntries),
    };
    const materialJson = JSON.stringify(data);
    const materialBytes = Buffer.byteLength(materialJson, "utf8");
    if (materialBytes > MAX_MATERIAL_BYTES)
      return { status: "blocked", reason: "material_limit" };
    return {
      status: "ready",
      reviewKey: createHash("sha256").update(materialJson).digest("hex"),
      materialJson,
      messages: buildMessages(
        { materialJson },
        fields.some((f) => f.id.startsWith("biz-")),
      ),
      fieldIds: new Set(fields.map((field) => field.id)),
      materialBytes,
      data,
    };
  } finally {
    db.close();
  }
}

/** 回复校验：id 必须来自本次材料，不重复；null 值必须给理由。整批不合格即作废。 */
export function checkBusinessFillReply(
  content: string,
  fieldIds: Set<string>,
): CheckedBusinessFillReply {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return { status: "invalid", reason: "not_json" };
  }
  if (typeof parsed !== "object" || parsed === null)
    return { status: "invalid", reason: "not_object" };
  const values = (parsed as { values?: unknown }).values;
  if (!Array.isArray(values)) return { status: "invalid", reason: "no_values" };

  const seen = new Set<string>();
  const result: BusinessFillValue[] = [];
  for (const entry of values) {
    if (typeof entry !== "object" || entry === null)
      return { status: "invalid", reason: "value_not_object" };
    const item = entry as Record<string, unknown>;
    if (typeof item.id !== "string" || !fieldIds.has(item.id))
      return { status: "invalid", reason: "unknown_field" };
    if (seen.has(item.id))
      return { status: "invalid", reason: "duplicate_field" };
    seen.add(item.id);
    const reason =
      typeof item.reason === "string" ? item.reason.trim().slice(0, 60) : "";
    if (item.value === null || item.value === undefined) {
      if (!reason) return { status: "invalid", reason: "reason_required" };
      result.push({ fieldId: item.id, value: null, reason });
      continue;
    }
    if (typeof item.value !== "string")
      return { status: "invalid", reason: "invalid_value" };
    const value = item.value.trim();
    if (
      !value ||
      value.length > (/^biz-(answer|letter)-/u.test(item.id) ? 800 : 200)
    )
      return { status: "invalid", reason: "invalid_value" };
    result.push({ fieldId: item.id, value, reason });
  }
  if (seen.size !== fieldIds.size)
    return { status: "invalid", reason: "missing_field" };
  return { status: "ready", values: result };
}

export { outputSchema };
