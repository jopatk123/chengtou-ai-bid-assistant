import { conditionalFields } from "./conditional-fields";
import { coveredTemplateFields } from "./full-book-response";
import { clauseFields } from "./business-clauses";
import { personnelFields } from "./personnel";
import { businessImageManifest, frozenImageReader } from "./full-book-images";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { pendingMarker } from "@chengtou/contracts";
import type {
  BusinessDraftSnapshot,
  DraftExportWarning,
  TechnicalDraftSnapshot,
} from "@chengtou/contracts";
import { staleOwners } from "../dependencies/dependency";
import { readFieldRows } from "../template/template-field-sidecar";
import { listConfirmedRuleTables } from "./business-rule-tables";
import {
  readBusinessChapters,
  renderBusinessDraft,
  parseImageIds,
} from "./business-fill-docx";
import {
  mergeTechnicalAndBusinessDocx,
  saveFullBookFailureScene,
} from "./full-book-merge";

function blankFile(folder: string, version: number) {
  const blank = readFileSync(
    join(folder, "template", `v${version}`, "blank.docx"),
  );
  return { blank, sha: createHash("sha256").update(blank).digest("hex") };
}

export function fullBookInputs(
  db: DatabaseSync,
  folder: string,
  technicalChapters: TechnicalDraftSnapshot["chapters"] = [],
): Pick<TechnicalDraftSnapshot, "workMode" | "business" | "ruleTables"> {
  const mode = db.prepare("SELECT mode FROM project LIMIT 1").get()?.mode;
  if (mode !== "full") return {};
  const result = {
    workMode: "full" as const,
    ruleTables: listConfirmedRuleTables(db),
  };
  const template = db
    .prepare(
      "SELECT id,version,status FROM template ORDER BY version DESC LIMIT 1",
    )
    .get();
  if (template?.status !== "confirmed") return result;
  const version = Number(template.version);
  const stale = new Set(staleOwners(db, "template_field"));
  const fields = coveredTemplateFields(
    personnelFields(
      db,
      clauseFields(
        db,
        String(template.id),
        conditionalFields(
          db,
          String(template.id),
          readFieldRows(db, String(template.id)),
        ),
      ),
      stale,
    ),
    technicalChapters,
  );
  const staleIds = fields
    .map((row) => String(row.id))
    .filter((id) => stale.has(id));
  const images = businessImageManifest(
    fields.filter((field) => !stale.has(String(field.id))),
  );
  let blankSha256: string;
  let chapters: BusinessDraftSnapshot["chapters"];
  try {
    blankSha256 = blankFile(folder, version).sha;
    chapters = readBusinessChapters(folder, version);
  } catch (error) {
    // 文件被移走时项目仍须能打开，历史导出件也应能独立校验。
    if (
      (error as NodeJS.ErrnoException).code === "ENOENT" ||
      error instanceof SyntaxError
    )
      return result;
    throw error;
  }
  return {
    ...result,
    business: {
      version,
      blankSha256,
      chapters,
      fields,
      staleIds,
      ...(images !== undefined && { images }),
    },
  };
}

export function businessWarnings(
  business?: BusinessDraftSnapshot,
): DraftExportWarning[] {
  if (!business)
    return [
      { kind: "business", message: "请先导入并确认当前商务模版，才能合册。" },
    ];
  const warnings: DraftExportWarning[] = [];
  if (
    business.fields.some(
      (f) =>
        f.form_lot && (!f.form_item || pendingMarker.test(String(f.form_item))),
    )
  )
    warnings.push({
      kind: "business",
      message: "品目号由采购包与标的序号推定，请在项目事实中核对并确认品目号。",
    });
  const stale = new Set(business.staleIds);
  const available = new Set(business.images?.map((image) => image.id));
  const pendingRows = new Set<number>();
  for (const field of business.fields) {
    if (
      typeof field.form_index === "number" &&
      /^biz-(?:answer|deviation)-/u.test(String(field.id)) &&
      field.status !== "na" &&
      (field.status !== "filled" ||
        pendingMarker.test(String(field.value_json)))
    ) {
      pendingRows.add(field.form_index + 1);
      continue;
    }
    const ids = parseImageIds(field);
    if (stale.has(String(field.id)))
      warnings.push({
        kind: "business",
        message: `商务字段「${field.name}」待复核。`,
      });
    else if (
      pendingMarker.test(
        String(field.status === "na" ? field.na_reason : field.value_json),
      )
    )
      warnings.push({
        kind: "business",
        message: `商务字段「${field.name}」仍有待填写或待复核标记。`,
      });
    else if (
      field.required &&
      field.status !== "na" &&
      (field.status !== "filled" || field.signature)
    )
      warnings.push({
        kind: "business",
        message: `商务必填项「${field.name}」未能回填，请核对。`,
      });
    else if (
      field.required &&
      field.kind === "attachment" &&
      field.status === "filled" &&
      (!ids.length || ids.some((id) => !available.has(id)))
    )
      warnings.push({
        kind: "business",
        message: `商务附件「${field.name}」缺少可嵌入的图片，请核对。`,
      });
  }
  if (pendingRows.size)
    warnings.push({
      kind: "business",
      message:
        "商务条件响应表仍有 " +
        pendingRows.size +
        " 项答复或偏离说明待核对，请在商务审核中逐项确认。",
    });
  return warnings;
}

export async function renderFullBook(
  folder: string,
  technical: Buffer,
  business: BusinessDraftSnapshot | undefined,
  final: boolean,
) {
  try {
    if (!business) throw new Error("请先导入并确认当前商务模版，才能合册。");
    const { blank, sha } = blankFile(folder, business.version);
    if (sha !== business.blankSha256)
      throw new Error("商务空白底稿已变化，无法按快照合册。");
    const stale = new Set(business.staleIds);
    const fields = business.fields.map((row) =>
      stale.has(String(row.id)) ? { ...row, status: "unresolved" } : row,
    );
    const { output, skipped } = await renderBusinessDraft(
      blank,
      fields,
      business.chapters,
      frozenImageReader(folder, business),
    );
    if (final) {
      const required = new Set(
        fields.filter((row) => row.required).map((row) => row.id),
      );
      const missing = skipped.filter((item) => required.has(item.fieldId));
      if (missing.length)
        throw new Error(
          "合册定稿缺少必填项：" + missing.map((item) => item.name).join("、"),
        );
    }
    return await mergeTechnicalAndBusinessDocx(
      technical,
      output,
      final && fields.some((f) => f.covered_by_response),
    );
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : "合册合并失败。";
    await saveFullBookFailureScene(folder, {
      stage: "merge",
      message,
      technicalBytes: technical.length,
    });
    throw cause;
  }
}
