import { existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { StepStatus } from "@chengtou/contracts";
import { staleOwners } from "../dependencies/dependency";
import { hasTable } from "../../infra/db/table-columns";
import {
  readFieldRows,
  type FieldRow,
} from "../template/template-field-sidecar";
import { readTemplateSummaryFromDatabase } from "../template/template-read";

/**
 * 独立商务标没有技术目录，写作进度按已确认模板上的回填情况计算。
 * 与技术写作一致：做到一半记进行中，不因尚有待核字段而标成已完成。
 */
export function readBusinessWritingProgress(db: DatabaseSync): StepStatus {
  if (!hasTable(db, "template")) return "not_started";
  const summary = readTemplateSummaryFromDatabase(db);
  if (!summary) return "not_started";
  const rows = readFieldRows(db, summary.id);
  const reviewIds = new Set(staleOwners(db, "template_field"));
  const stale =
    summary.status !== "confirmed" ||
    rows.some((row) => row.status === "stale") ||
    rows.some((row) => reviewIds.has(String(row.id)));
  if (stale)
    return rows.some(hasFillActivity) || reviewIds.size
      ? "stale"
      : "not_started";
  return rows.some(hasFillActivity) ? "in_progress" : "not_started";
}

/**
 * 独立商务标导出进度看当前模板版本是否已生成回填底稿。
 * 合册仍走技术导出快照，不使用这份文件。
 */
export function readBusinessExportProgress(
  db: DatabaseSync,
  folder: string,
): StepStatus {
  if (!hasTable(db, "template")) return "not_started";
  const summary = readTemplateSummaryFromDatabase(db);
  if (!summary) return "not_started";
  const path = join(folder, "template", `v${summary.version}`, "filled.docx");
  if (!existsSync(path)) return "not_started";
  return summary.status === "confirmed" ? "completed" : "stale";
}

function hasFillActivity(row: FieldRow): boolean {
  return (
    Boolean(row.value_json) ||
    row.status === "na" ||
    row.status === "unresolved"
  );
}
