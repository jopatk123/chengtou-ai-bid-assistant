import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type {
  DeleteLibraryEntryResult,
  LibraryPerformance,
  SaveLibraryPerformanceResult,
} from "@chengtou/contracts";
import { libraryAssetExists } from "./assets";
import { entryId } from "./field-rules";
import { withLibrary } from "./library-db";
import { normalizeSavePerformanceRequest } from "./performance-request";
import { optionalText, parseStringArray } from "./row-values";

const COLUMNS =
  "id, project_name, client_name, amount, completed_at, role, description, proof_asset_ids_json, updated_at";

/** 资信库业绩行映射；缺列按空值，V2 的 signed_at 视为完工时间。 */
export function readPerformance(
  row: Record<string, unknown>,
): LibraryPerformance {
  return {
    id: row.id == null ? "" : String(row.id),
    projectName: row.project_name == null ? "" : String(row.project_name),
    clientName: optionalText(row.client_name),
    amountWan:
      row.amount === null || row.amount === undefined
        ? null
        : Number(row.amount),
    completedAt: optionalText(row.completed_at ?? row.signed_at),
    role: optionalText(row.role),
    proofAssetIds: parseStringArray(row.proof_asset_ids_json),
    description: optionalText(row.description),
    updatedAt: row.updated_at == null ? "" : String(row.updated_at),
  };
}

function performanceExists(db: DatabaseSync, id: string): boolean {
  return Boolean(
    db.prepare("SELECT 1 FROM credential_performance WHERE id=?").get(id),
  );
}

/** 证明图片必须都在资料库里，避免条目指向已删除的图片。 */
function missingAssetId(db: DatabaseSync, assetIds: string[]): boolean {
  return assetIds.some((id) => !libraryAssetExists(db, id));
}

export function listLibraryPerformances(file: string): LibraryPerformance[] {
  return withLibrary(file, (db) =>
    db
      .prepare(
        `SELECT ${COLUMNS} FROM credential_performance
         ORDER BY completed_at IS NULL, completed_at DESC, project_name, id`,
      )
      .all()
      .map(readPerformance),
  );
}

export function saveLibraryPerformance(
  file: string,
  request: unknown,
): SaveLibraryPerformanceResult {
  const normalized = normalizeSavePerformanceRequest(request);
  if (normalized.status === "invalid") return normalized;
  const { performance } = normalized;
  return withLibrary(file, (db) => {
    if (performance.id && !performanceExists(db, performance.id))
      return { status: "not_found" };
    if (missingAssetId(db, performance.proofAssetIds))
      return { status: "invalid", reason: "unknown_asset" };

    const id = performance.id ?? randomUUID();
    db.prepare(
      `INSERT INTO credential_performance (
         id, project_name, client_name, amount, completed_at, role,
         description, proof_asset_ids_json, updated_at
       ) VALUES (?,?,?,?,?,?,?,?,?)
       ON CONFLICT(id) DO UPDATE SET
         project_name=excluded.project_name,
         client_name=excluded.client_name,
         amount=excluded.amount,
         completed_at=excluded.completed_at,
         role=excluded.role,
         description=excluded.description,
         proof_asset_ids_json=excluded.proof_asset_ids_json,
         updated_at=excluded.updated_at`,
    ).run(
      id,
      performance.projectName,
      performance.clientName,
      performance.amountWan,
      performance.completedAt,
      performance.role,
      performance.description,
      JSON.stringify(performance.proofAssetIds),
      new Date().toISOString(),
    );
    const saved = db
      .prepare(`SELECT ${COLUMNS} FROM credential_performance WHERE id=?`)
      .get(id);
    if (!saved) throw new Error("业绩保存失败。");
    return { status: "saved", performance: readPerformance(saved) };
  });
}

/** 删除业绩不删除它关联的证明图片。 */
export function deleteLibraryPerformance(
  file: string,
  performanceId: unknown,
): DeleteLibraryEntryResult {
  const id = entryId(performanceId);
  if (!id) return { status: "not_found" };
  return withLibrary(file, (db) => {
    const result = db
      .prepare("DELETE FROM credential_performance WHERE id=?")
      .run(id);
    return result.changes > 0 ? { status: "deleted" } : { status: "not_found" };
  });
}
