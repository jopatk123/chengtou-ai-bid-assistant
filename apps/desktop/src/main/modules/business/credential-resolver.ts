import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import type {
  LibraryCertificate,
  LibraryPerformance,
} from "@chengtou/contracts";
import { hasTable } from "../../infra/db/table-columns";
import { matchCredential, type CredentialMatch } from "./credential-match";
import { readCredentialRecords } from "./credential-records";

/** 资信库一次打开后的只读快照，供本批次字段匹配共用。 */
export interface CredentialLibrarySnapshot {
  profile: Record<string, unknown> | null;
  certificates: LibraryCertificate[];
  performances: LibraryPerformance[];
  existingAssetIds: Set<string>;
  assets: { id: string; name: string }[];
}

export type CredentialFieldResolution =
  | { kind: "fill"; value: string; imageIds: string[] }
  | { kind: "unresolved"; reason: string }
  | { kind: "none" };

export const CREDENTIAL_IMAGES_MISSING =
  "资信库中该项关联图片已不存在，未回填以免少图";
export const CREDENTIAL_IMAGES_EMPTY = "资信库中该项没有关联图片";

const emptySnapshot = (): CredentialLibrarySnapshot => ({
  profile: null,
  certificates: [],
  performances: [],
  existingAssetIds: new Set(),
  assets: [],
});

/** 本地日历日 `YYYY-MM-DD`，与证书有效期按日比较。 */
export function localToday(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * 只打开一次资信库，读企业信息、证书、业绩和现存资产。
 * 库文件不存在时按没有资信库处理。
 */
export function loadCredentialLibrary(
  libraryFile: string | null,
): CredentialLibrarySnapshot {
  if (!libraryFile || !existsSync(libraryFile)) return emptySnapshot();
  const library = new DatabaseSync(libraryFile, { readOnly: true });
  try {
    const records = readCredentialRecords(library);
    const assets = readAssets(library);
    return {
      profile: readProfile(library),
      certificates: records.certificates,
      performances: records.performances,
      existingAssetIds: new Set(assets.map((asset) => asset.id)),
      assets,
    };
  } finally {
    library.close();
  }
}

function matchLibraryCredential(
  fieldName: string,
  snapshot: CredentialLibrarySnapshot,
  today: string,
): CredentialMatch | null {
  const match = matchCredential(
    fieldName,
    snapshot.certificates,
    snapshot.performances,
    today,
  );
  if (match) return match;
  // 已删记录、通用字段或资料库为空时，同样不能让模型猜证号和业绩。
  const key = fieldName.normalize("NFKC").replace(/[\s():]/g, "");
  if (
    /(?:证书编号|证书号|资质编号|许可证编号|业绩(?:项目名称|委托单位|完工年月|合同金额.*|证明材料))$/.test(
      key,
    )
  )
    return {
      kind: "blocked",
      reason: "资信库未找到可唯一匹配的资料，请核对名称或手动选用",
    };
  return null;
}

/** 明确命中或 blocked 的字段不交给模型，也不用其它来源补。 */
export function credentialLocksField(
  fieldName: string,
  snapshot: CredentialLibrarySnapshot,
  today: string,
): boolean {
  return matchLibraryCredential(fieldName, snapshot, today) !== null;
}

/**
 * 关联图片保序去重；任一 ID 不在现存资产中则失败，不能静默少图。
 * 空列表视为没有关联图片，由调用方按字段类型决定是否可填。
 */
export function bindExistingAssetIds(
  imageIds: readonly string[],
  existing: ReadonlySet<string>,
): { ok: true; ids: string[] } | { ok: false; reason: string } {
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const raw of imageIds) {
    const id = raw.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    if (!existing.has(id))
      return { ok: false, reason: CREDENTIAL_IMAGES_MISSING };
    ids.push(id);
  }
  return { ok: true, ids };
}

/**
 * 按匹配结果决定本地回填。`none` 表示与资质业绩无关，由调用方走原权威或附件兼容。
 * 附件只使用真实存在的关联资产；缺图或 blocked 给出具体原因。
 */
export function resolveCredentialField(
  fieldName: string,
  fieldKind: string,
  snapshot: CredentialLibrarySnapshot,
  today: string,
): CredentialFieldResolution {
  const match = matchLibraryCredential(fieldName, snapshot, today);
  if (!match) return { kind: "none" };
  if (match.kind === "blocked")
    return { kind: "unresolved", reason: match.reason };

  if (fieldKind !== "attachment") {
    return match.value === null
      ? {
          kind: "unresolved",
          reason: "请在模板中将此字段类型改为附件后重新回填",
        }
      : { kind: "fill", value: match.value, imageIds: [] };
  }
  const bound = bindExistingAssetIds(match.imageIds, snapshot.existingAssetIds);
  if (!bound.ok) return { kind: "unresolved", reason: bound.reason };
  if (!bound.ids.length)
    return { kind: "unresolved", reason: CREDENTIAL_IMAGES_EMPTY };
  return {
    kind: "fill",
    value: `【已附 ${bound.ids.length} 张图片】`,
    imageIds: bound.ids,
  };
}

function readProfile(db: DatabaseSync): Record<string, unknown> | null {
  if (!hasTable(db, "credential_profile")) return null;
  const row = db
    .prepare(
      `SELECT company_name,credit_code,legal_representative,address,contact_person,
              contact_phone,email,bank_name,bank_account
       FROM credential_profile ORDER BY updated_at DESC LIMIT 1`,
    )
    .get() as Record<string, unknown> | undefined;
  return row ?? null;
}

function readAssets(db: DatabaseSync): { id: string; name: string }[] {
  if (!hasTable(db, "credential_asset")) return [];
  return (
    db
      .prepare("SELECT id,name FROM credential_asset ORDER BY created_at")
      .all() as Record<string, unknown>[]
  ).map((row) => ({
    id: String(row.id),
    name: String(row.name ?? ""),
  }));
}
