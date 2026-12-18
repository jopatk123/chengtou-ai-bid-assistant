import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type {
  DeleteLibraryEntryResult,
  LibraryCertificate,
  SaveLibraryCertificateResult,
} from "@chengtou/contracts";
import { libraryAssetExists } from "./assets";
import { normalizeSaveCertificateRequest } from "./certificate-request";
import { entryId } from "./field-rules";
import { withLibrary } from "./library-db";
import { optionalText, parseStringArray } from "./row-values";

const COLUMNS =
  "id, name, certificate_no, issuer, valid_from, valid_to, category, image_asset_ids_json, notes, updated_at";

/** 资信库证书行映射；缺列按空值，供列表与只读全量读取共用。 */
export function readCertificate(
  row: Record<string, unknown>,
): LibraryCertificate {
  return {
    id: row.id == null ? "" : String(row.id),
    name: row.name == null ? "" : String(row.name),
    number: optionalText(row.certificate_no),
    issuer: optionalText(row.issuer),
    validFrom: optionalText(row.valid_from),
    validUntil: optionalText(row.valid_to),
    category: optionalText(row.category),
    imageAssetIds: parseStringArray(row.image_asset_ids_json),
    notes: optionalText(row.notes),
    updatedAt: row.updated_at == null ? "" : String(row.updated_at),
  };
}

function certificateExists(db: DatabaseSync, id: string): boolean {
  return Boolean(
    db.prepare("SELECT 1 FROM credential_certificate WHERE id=?").get(id),
  );
}

/** 关联的图片必须都在资料库里，避免条目指向已删除的图片。 */
function missingAssetId(db: DatabaseSync, assetIds: string[]): boolean {
  return assetIds.some((id) => !libraryAssetExists(db, id));
}

export function listLibraryCertificates(file: string): LibraryCertificate[] {
  return withLibrary(file, (db) =>
    db
      .prepare(
        `SELECT ${COLUMNS} FROM credential_certificate ORDER BY name, id`,
      )
      .all()
      .map(readCertificate),
  );
}

export function saveLibraryCertificate(
  file: string,
  request: unknown,
): SaveLibraryCertificateResult {
  const normalized = normalizeSaveCertificateRequest(request);
  if (normalized.status === "invalid") return normalized;
  const { certificate } = normalized;
  return withLibrary(file, (db) => {
    if (certificate.id && !certificateExists(db, certificate.id))
      return { status: "not_found" };
    if (missingAssetId(db, certificate.imageAssetIds))
      return { status: "invalid", reason: "unknown_asset" };

    const id = certificate.id ?? randomUUID();
    db.prepare(
      `INSERT INTO credential_certificate (
         id, name, certificate_no, issuer, valid_from, valid_to, category,
         image_asset_ids_json, notes, updated_at
       ) VALUES (?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(id) DO UPDATE SET
         name=excluded.name,
         certificate_no=excluded.certificate_no,
         issuer=excluded.issuer,
         valid_from=excluded.valid_from,
         valid_to=excluded.valid_to,
         category=excluded.category,
         image_asset_ids_json=excluded.image_asset_ids_json,
         notes=excluded.notes,
         updated_at=excluded.updated_at`,
    ).run(
      id,
      certificate.name,
      certificate.number,
      certificate.issuer,
      certificate.validFrom,
      certificate.validUntil,
      certificate.category,
      JSON.stringify(certificate.imageAssetIds),
      certificate.notes,
      new Date().toISOString(),
    );
    const saved = db
      .prepare(`SELECT ${COLUMNS} FROM credential_certificate WHERE id=?`)
      .get(id);
    if (!saved) throw new Error("证书保存失败。");
    return { status: "saved", certificate: readCertificate(saved) };
  });
}

/** 删除证书不删除它关联的图片。 */
export function deleteLibraryCertificate(
  file: string,
  certificateId: unknown,
): DeleteLibraryEntryResult {
  const id = entryId(certificateId);
  if (!id) return { status: "not_found" };
  return withLibrary(file, (db) => {
    const result = db
      .prepare("DELETE FROM credential_certificate WHERE id=?")
      .run(id);
    return result.changes > 0 ? { status: "deleted" } : { status: "not_found" };
  });
}
