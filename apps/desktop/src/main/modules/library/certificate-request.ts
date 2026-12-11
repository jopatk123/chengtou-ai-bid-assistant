import type { SaveLibraryCertificateResult } from "@chengtou/contracts";
import {
  assetIdList,
  dateText,
  entryId,
  isRecord,
  nameText,
  plainText,
} from "./field-rules";

export type NormalizedLibraryCertificate = {
  /** `null` 表示新增。 */
  id: string | null;
  name: string;
  number: string | null;
  issuer: string | null;
  validFrom: string | null;
  validUntil: string | null;
  category: string | null;
  imageAssetIds: string[];
  notes: string | null;
};

type InvalidReason = Extract<
  SaveLibraryCertificateResult,
  { status: "invalid" }
>["reason"];

export type NormalizeLibraryCertificateResult =
  | { status: "ready"; certificate: NormalizedLibraryCertificate }
  | { status: "invalid"; reason: InvalidReason };

/** 校验并规整证书保存请求；图片 ID 是否存在由写入模块核对。 */
export function normalizeSaveCertificateRequest(
  request: unknown,
): NormalizeLibraryCertificateResult {
  if (!isRecord(request)) return { status: "invalid", reason: "malformed" };
  let id: string | null = null;
  if (request.id !== undefined && request.id !== null) {
    const parsed = entryId(request.id);
    if (!parsed) return { status: "invalid", reason: "malformed" };
    id = parsed;
  }

  const name = nameText(request.name);
  if (!name.ok) return { status: "invalid", reason: name.reason };
  const number = plainText(request.number);
  if (!number.ok) return { status: "invalid", reason: number.reason };
  const issuer = plainText(request.issuer);
  if (!issuer.ok) return { status: "invalid", reason: issuer.reason };
  const category = plainText(request.category);
  if (!category.ok) return { status: "invalid", reason: category.reason };
  const notes = plainText(request.notes);
  if (!notes.ok) return { status: "invalid", reason: notes.reason };

  const validFrom = dateText(request.validFrom);
  if (!validFrom.ok) return { status: "invalid", reason: validFrom.reason };
  const validUntil = dateText(request.validUntil);
  if (!validUntil.ok) return { status: "invalid", reason: validUntil.reason };
  if (validFrom.date && validUntil.date && validFrom.date > validUntil.date)
    return { status: "invalid", reason: "date_invalid" };

  const imageAssetIds = assetIdList(request.imageAssetIds);
  if (!imageAssetIds.ok)
    return { status: "invalid", reason: imageAssetIds.reason };

  return {
    status: "ready",
    certificate: {
      id,
      name: name.text,
      number: number.text,
      issuer: issuer.text,
      validFrom: validFrom.date,
      validUntil: validUntil.date,
      category: category.text,
      imageAssetIds: imageAssetIds.items,
      notes: notes.text,
    },
  };
}
